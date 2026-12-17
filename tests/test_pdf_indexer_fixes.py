import os
import sys
import inspect
import tempfile
import unittest
from unittest.mock import patch
import pymupdf

# Ensure project root is in path
project_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if project_root not in sys.path:
    sys.path.insert(0, project_root)

from src.ingestion import indexer
from src.ingestion.indexer import (
    INDEXER_VERSION,
    CoordinateAnchor,
    IndexedDocument,
    _append_table_continuation,
    _dedupe_anchor_id,
    detect_section_header,
    is_non_prose_metadata_block,
    order_page_blocks,
    parse_and_index_pdf,
)
from src.appraisal.qa import PaperQAEngine
from src.appraisal.sanitizer import sanitize_and_verify_appraisal
from src.api import server


class TestPdfIndexerFixes(unittest.TestCase):

    # -----------------------------------------------------------------------
    # Bug #1: Multi-block / multi-page table text sync & page-bounded geometry
    # -----------------------------------------------------------------------
    def test_bug1_table_continuation_text_sync_and_multipage_geometry(self):
        doc = IndexedDocument(filename="trial.pdf", doc_header="Header")
        t_anchor = CoordinateAnchor(
            anchor_id="[Results, Table 1]",
            section="Results",
            item_type="table",
            index=1,
            text="Table 1. Baseline Characteristics",
            page_number=4,
            page_width=612.0,
            page_height=792.0,
            bbox=[50.0, 100.0, 550.0, 140.0],
        )
        doc.anchor_metadata["[Results, Table 1]"] = t_anchor
        doc.all_anchors["[Results, Table 1]"] = t_anchor.text

        # 1) Same-page continuation (page 4): expands bbox & syncs both text stores
        _append_table_continuation(
            doc, "[Results, Table 1]", "Age, mean (SD) | 62.4 | 61.9", (45.0, 150.0, 560.0, 220.0), page_num=4
        )
        self.assertEqual(t_anchor.bbox, [45.0, 100.0, 560.0, 220.0])
        self.assertIsNone(t_anchor.overflow_page)
        self.assertIsNone(t_anchor.overflow_bbox)
        self.assertEqual(t_anchor.text, doc.all_anchors["[Results, Table 1]"])
        self.assertIn("Age, mean (SD)", t_anchor.text)

        # 2) Next-page continuation (page 5): leaves page-4 bbox intact, sets overflow_page/overflow_bbox
        _append_table_continuation(
            doc, "[Results, Table 1]", "Adverse events | 12 (4.1%) | 9 (3.0%)", (55.0, 80.0, 540.0, 180.0), page_num=5
        )
        self.assertEqual(t_anchor.bbox, [45.0, 100.0, 560.0, 220.0])
        self.assertEqual(t_anchor.overflow_page, 5)
        self.assertEqual(t_anchor.overflow_bbox, [55.0, 80.0, 540.0, 180.0])
        self.assertEqual(t_anchor.text, doc.all_anchors["[Results, Table 1]"])
        self.assertIn("Adverse events", t_anchor.text)

        # Second block on page 5 merges into overflow_bbox only
        _append_table_continuation(
            doc, "[Results, Table 1]", "Serious AEs | 2 (0.7%) | 1 (0.3%)", (50.0, 190.0, 555.0, 260.0), page_num=5
        )
        self.assertEqual(t_anchor.bbox, [45.0, 100.0, 560.0, 220.0])
        self.assertEqual(t_anchor.overflow_page, 5)
        self.assertEqual(t_anchor.overflow_bbox, [50.0, 80.0, 555.0, 260.0])

        # 3) Page + 2 continuation (page 6): text-only append, zero geometry mutation
        _append_table_continuation(
            doc, "[Results, Table 1]", "Withdrawals | 3 (1.0%) | 2 (0.7%)", (10.0, 10.0, 600.0, 700.0), page_num=6
        )
        self.assertEqual(t_anchor.bbox, [45.0, 100.0, 560.0, 220.0])
        self.assertEqual(t_anchor.overflow_page, 5)
        self.assertEqual(t_anchor.overflow_bbox, [50.0, 80.0, 555.0, 260.0])
        self.assertEqual(t_anchor.text, doc.all_anchors["[Results, Table 1]"])
        self.assertIn("Withdrawals", t_anchor.text)

        # PaperQAEngine ("Ask") reads anchor_metadata.text and now sees all 3 pages of rows
        qa_ctx, valid_anchors = PaperQAEngine(api_key="dummy").assemble_manuscript_context(doc)
        self.assertIn("Age, mean (SD)", qa_ctx)
        self.assertIn("Serious AEs", qa_ctx)
        self.assertIn("Withdrawals", qa_ctx)
        self.assertIn("[Results, Table 1]", valid_anchors)

    # -----------------------------------------------------------------------
    # Bug #2: Funding, COI, & Disclosures preserved in Disclosures section
    # -----------------------------------------------------------------------
    def test_bug2_disclosure_headers_and_page1_abstract_guard(self):
        for hdr in [
            "Declarations",
            "Conflict of Interest",
            "Conflicts of Interest",
            "Competing Interests",
            "Acknowledgements",
            "Funding",
            "Funding/Support",
            "Role of the Funder",
            "Author Contributions",
            "Data Sharing Statement",
        ]:
            self.assertEqual(
                detect_section_header(hdr, current_section="Discussion", page_num=5),
                "Disclosures",
                f"Failed header mapping for: {hdr}",
            )

        # References must stay References
        self.assertEqual(detect_section_header("References", current_section="Disclosures", page_num=6), "References")
        self.assertEqual(detect_section_header("Bibliography", current_section="Discussion", page_num=6), "References")

        # Page 1 structured-abstract Funding guard (e.g. Lancet abstracts)
        self.assertIsNone(detect_section_header("Funding", current_section="Abstract", page_num=1))
        self.assertIsNone(detect_section_header("Funding: National Institutes of Health.", current_section="Abstract", page_num=1))
        self.assertIsNone(detect_section_header("Funding: Pfizer Inc.", current_section="Abstract", page_num=2))

    def test_bug2_disclosures_not_classified_as_meta(self):
        with pymupdf.open() as doc:
            page = doc.new_page(width=612, height=792)
            for txt in [
                "Funding/Support: This study was funded by Acme Pharma.",
                "Conflict of Interest Disclosures: Dr. Smith reported receiving grants from Acme.",
                "Role of the Sponsor: The funder had no role in data analysis.",
                "Author contributions: Dr. A drafted the manuscript.",
                "Competing interests: The authors declare no competing interests.",
            ]:
                self.assertFalse(is_non_prose_metadata_block((50.0, 300.0, 550.0, 340.0), page, txt, page_num=5))

    def test_bug2_end_to_end_pdf_disclosures_and_mid_paragraph_guard(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pdf_path = os.path.join(tmpdir, "synthetic_disclosures.pdf")
            with pymupdf.open() as doc:
                p1 = doc.new_page(width=612, height=792)
                p1.insert_text((50, 60), "Randomized Trial of Drug X vs Placebo", fontsize=14)
                p1.insert_text((50, 100), "Abstract", fontsize=11)
                p1.insert_text((50, 125), "Background: Drug X was tested in 400 adults with hypertension.", fontsize=10)
                p1.insert_text((50, 150), "Funding: Supported by the National Heart Institute grant R01.", fontsize=10)

                p2 = doc.new_page(width=612, height=792)
                p2.insert_text((50, 70), "Methods", fontsize=11)
                p2.insert_text(
                    (50, 100),
                    "Patients were randomized 1:1. We documented the role of the funder in our protocol.",
                    fontsize=10,
                )
                p2.insert_text((50, 150), "Results", fontsize=11)
                p2.insert_text((50, 180), "Primary endpoint occurred in 12% vs 18% (p = 0.04).", fontsize=10)
                p2.insert_text((50, 230), "Discussion", fontsize=11)
                p2.insert_text((50, 260), "These findings support further evaluation in larger cohorts.", fontsize=10)
                p2.insert_text((50, 320), "Funding/Support: This trial was funded by Acme Pharmaceuticals.", fontsize=10)
                p2.insert_text((50, 360), "Conflict of Interest Disclosures: Dr. Jones received consulting fees.", fontsize=10)
                p2.insert_text((50, 410), "References", fontsize=11)
                p2.insert_text((50, 440), "1. Smith J, Doe A. Prior trial of Drug X. NEJM. 2022;386:100-110.", fontsize=10)
                doc.save(pdf_path)

            indexed = parse_and_index_pdf(pdf_path)

            # Mid-paragraph mention of "role of the funder" stays in Methods
            methods_text = " ".join(a.text for a in indexed.sections.get("Methods", []))
            self.assertIn("role of the funder", methods_text.lower())

            # Inline disclosures land in Disclosures section (not Meta or References)
            self.assertIn("Disclosures", indexed.sections)
            disc_anchors = indexed.sections["Disclosures"]
            disc_text = " ".join(a.text for a in disc_anchors)
            self.assertIn("Acme Pharmaceuticals", disc_text)
            self.assertIn("consulting fees", disc_text)
            self.assertTrue(all(a.anchor_id.startswith("[Disclosures, Para ") for a in disc_anchors))

            # Ask (PaperQAEngine) sees Disclosures
            qa_ctx, _ = PaperQAEngine(api_key="dummy").assemble_manuscript_context(indexed)
            self.assertIn("Acme Pharmaceuticals", qa_ctx)
            self.assertIn("consulting fees", qa_ctx)

            # Sanitizer verifies [Disclosures, Para 1]
            san = sanitize_and_verify_appraisal("Trial was industry-funded [Disclosures, Para 1].", indexed.all_anchors)
            self.assertIn("[Disclosures, Para 1]", san.verified_anchors)
            self.assertEqual(san.invalid_anchors, [])

    # -----------------------------------------------------------------------
    # Bug #3: order_page_blocks() passes real page_num instead of hardcoded 1
    # -----------------------------------------------------------------------
    def test_bug3_order_page_blocks_filters_page3_running_footer(self):
        with pymupdf.open() as doc:
            page = doc.new_page(width=612, height=792)
            footer_block = (
                50.0, 755.0, 500.0, 770.0,
                "JAMA Internal Medicine 2025 | doi:10.1001/jamainternmed.2025.0001", 0, 0
            )
            body_block = (
                50.0, 200.0, 500.0, 250.0,
                "Patients in the intervention arm showed improved survival.", 0, 0
            )

            # On page 3, bottom running footer must be filtered out (not rescued by Page 1 Condition A)
            p3_blocks = order_page_blocks([body_block, footer_block], page, page_num=3)
            p3_texts = [t for _, t in p3_blocks]
            self.assertTrue(any("improved survival" in t for t in p3_texts))
            self.assertFalse(any("jamainternmed" in t for t in p3_texts))

            # Default page_num=1 backwards-compatibility check (2-arg call still works)
            p1_blocks = order_page_blocks([body_block], page)
            self.assertEqual(len(p1_blocks), 1)

    # -----------------------------------------------------------------------
    # Bug #4: Collision-only suffixing & resolve_anchor() suffixed-ID resolution
    # -----------------------------------------------------------------------
    def test_bug4_dedupe_anchor_id_and_resolve_anchor(self):
        existing = {}
        for base in [
            "[Results, Table 1]",
            "[Results, Table p4_120]",
            "[Results, Meta p4_120]",
            "[Results, TableNote p4_120]",
            "[Results, Fig 1]",
            "[Results, FigLegend p4_120]",
            "[Results, Box p4_120]",
        ]:
            first = _dedupe_anchor_id(base, existing)
            self.assertEqual(first, base)  # Unchanged when no collision
            existing[first] = True
            second = _dedupe_anchor_id(base, existing)
            self.assertEqual(second, base[:-1] + "_2]")
            existing[second] = True
            third = _dedupe_anchor_id(base, existing)
            self.assertEqual(third, base[:-1] + "_3]")
            existing[third] = True

        # Verify resolve_anchor() resolves suffixed IDs (exact, bracketless, and case-insensitive)
        doc = IndexedDocument(filename="collide.pdf", doc_header="Header")
        a1 = CoordinateAnchor(
            anchor_id="[Results, Table 1]", section="Results", item_type="table", index=1,
            text="First Table 1", page_number=3, page_width=612, page_height=792, bbox=[50, 100, 550, 200]
        )
        a2 = CoordinateAnchor(
            anchor_id="[Results, Table 1_2]", section="Results", item_type="table", index=1,
            text="Second Table 1", page_number=4, page_width=612, page_height=792, bbox=[50, 100, 550, 200]
        )
        a3 = CoordinateAnchor(
            anchor_id="[Methods, Table p4_120_2]", section="Methods", item_type="table", index=0,
            text="Second Table at y=120", page_number=4, page_width=612, page_height=792, bbox=[310, 120, 550, 220]
        )
        for a in (a1, a2, a3):
            doc.anchor_metadata[a.anchor_id] = a
            doc.all_anchors[a.anchor_id] = a.text

        self.assertEqual(server.resolve_anchor(doc, "[Results, Table 1_2]").text, "Second Table 1")
        self.assertEqual(server.resolve_anchor(doc, "Results, Table 1_2").text, "Second Table 1")
        self.assertEqual(server.resolve_anchor(doc, "[results, table 1_2]").text, "Second Table 1")
        self.assertEqual(server.resolve_anchor(doc, "[Methods, Table p4_120_2]").text, "Second Table at y=120")
        self.assertEqual(server.resolve_anchor(doc, "[methods, table p4_120_2]").text, "Second Table at y=120")

    # -----------------------------------------------------------------------
    # Bug #6: pymupdf.open() context managers & view_anchor_crop() fallback
    # -----------------------------------------------------------------------
    def test_bug6_no_bare_pymupdf_open_and_handle_closed_on_error(self):
        # Static check: every pymupdf.open(...) in indexer.py and server.py must use `with`
        for mod in (indexer, server):
            src = inspect.getsource(mod)
            for line in src.splitlines():
                if "pymupdf.open(" in line and not line.strip().startswith("#"):
                    self.assertIn("with pymupdf.open(", line, f"Bare pymupdf.open in {mod.__name__}: {line.strip()}")

        # Runtime check: parse_and_index_pdf closes handle even if inner parser raises
        with tempfile.TemporaryDirectory() as tmpdir:
            pdf_path = os.path.join(tmpdir, "lock_test.pdf")
            with pymupdf.open() as doc:
                doc.new_page().insert_text((50, 50), "Test page")
                doc.save(pdf_path)

            with patch.object(indexer, "_parse_and_index_open_doc", side_effect=RuntimeError("simulated parser failure")):
                with self.assertRaisesRegex(RuntimeError, "simulated parser failure"):
                    parse_and_index_pdf(pdf_path)

            # On Windows, os.remove() would raise PermissionError if the PDF handle leaked
            os.remove(pdf_path)
            self.assertFalse(os.path.exists(pdf_path))

    def test_bug6_view_anchor_crop_empty_bbox_fallback_inside_with(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            pdf_path = os.path.join(tmpdir, "crop_fallback.pdf")
            with pymupdf.open() as doc:
                doc.new_page(width=612, height=792).insert_text((50, 100), "Sample Page Content")
                doc.save(pdf_path)

            indexed = IndexedDocument(filename="crop_fallback.pdf", doc_header="Header")
            anchor = CoordinateAnchor(
                anchor_id="[Results, Para 1]", section="Results", item_type="para", index=1,
                text="Sample Page Content", page_number=1, page_width=612, page_height=792, bbox=[]
            )
            indexed.anchor_metadata[anchor.anchor_id] = anchor
            indexed.all_anchors[anchor.anchor_id] = anchor.text

            with patch.object(server, "UPLOAD_DIR", tmpdir), patch.dict(server.CACHED_INDEX, {"crop_fallback.pdf": indexed}):
                resp = server.view_anchor_crop(filename="crop_fallback.pdf", anchor="[Results, Para 1]")
                self.assertEqual(resp.media_type, "image/png")
                self.assertGreater(len(resp.body), 100)

    # -----------------------------------------------------------------------
    # Cache Invalidation: INDEXER_VERSION in get_composite_global_cache_key()
    # -----------------------------------------------------------------------
    def test_indexer_version_cache_key_invalidation(self):
        self.assertEqual(INDEXER_VERSION, "v2_pdf_fixes")
        self.assertEqual(server.INDEXER_VERSION, INDEXER_VERSION)

        key_v2 = server.get_composite_global_cache_key("PMC1234567", "gemini-3.8-flash")
        with patch.object(server, "INDEXER_VERSION", "v3_future_indexer"):
            key_v3 = server.get_composite_global_cache_key("PMC1234567", "gemini-3.8-flash")
        self.assertNotEqual(key_v2, key_v3)


if __name__ == "__main__":
    unittest.main(verbosity=2)
