import os
import sys
import re
import io
import time
import random
import urllib.parse
from typing import Dict, Any, Optional, Tuple, List
import requests
import xml.etree.ElementTree as ET
from bs4 import BeautifulSoup
import pymupdf

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

def _resilient_get(url: str, headers: Optional[Dict[str, str]] = None, timeout: int = 12, max_retries: int = 3) -> requests.Response:
    """Execute GET request with exponential backoff on HTTP 429 and 503 rate limits."""
    # Ensure email and tool parameters are included on NCBI eutils calls to comply with policy
    if "ncbi.nlm.nih.gov" in url and "email=" not in url:
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}tool=FACT-App&email=drbiernd@gmail.com"
        
    last_exc = None
    for attempt in range(max_retries):
        try:
            resp = requests.get(url, headers=headers, timeout=timeout)
            if resp.status_code in (429, 503):
                sleep_time = (1.0 * (2 ** attempt)) + random.uniform(0.1, 0.4)
                time.sleep(sleep_time)
                continue
            return resp
        except Exception as e:
            last_exc = e
            time.sleep(0.5 * (attempt + 1))
    if last_exc:
        raise last_exc
    return requests.get(url, headers=headers, timeout=timeout)

class PaperFetcher:
    """Intelligent paper fetcher supporting PMC, PubMed, DOI, and journal URLs."""
    
    def __init__(self, upload_dir: str):
        self.upload_dir = upload_dir
        os.makedirs(upload_dir, exist_ok=True)
        self.headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf,*/*;q=0.8"
        }

    def resolve_url(self, raw_input: str) -> Dict[str, Any]:
        """
        Analyze an input URL, DOI, or PubMed ID.
        Returns a dict:
        {
            "status": "full_text_pdf" | "abstract_only" | "error",
            "pdf_filename": str (if full text or generated),
            "is_abstract_only": bool,
            "title": str,
            "abstract_text": str,
            "source_url": str,
            "message": str
        }
        """
        raw_clean = raw_input.strip()
        
        # 1. Check if direct PDF URL
        if raw_clean.lower().endswith(".pdf") or ".pdf?" in raw_clean.lower():
            return self._download_direct_pdf(raw_clean)

        # 2. Check for PubMed Central (PMC) ID or URL
        pmc_match = re.search(r'PMC(\d+)', raw_clean, re.IGNORECASE)
        if pmc_match:
            pmcid = pmc_match.group(1)
            return self._fetch_pmc_fulltext(pmcid, raw_clean)

        # 3. Check for PubMed (PMID) URL, explicit 'PMID: 12345678', or bare numeric PMID
        # Guard: NEVER match arbitrary 6-9 digit numbers embedded in non-PubMed journal URLs (e.g. jamanetwork.com/.../2844764)
        pmid_match = (
            re.search(r'(?:pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov/pubmed)/(\d+)', raw_clean, re.IGNORECASE)
            or re.search(r'europepmc\.org/(?:article|abstract)/med/(\d+)', raw_clean, re.IGNORECASE)
            or re.search(r'\bPMID[:\s#]+(\d{6,9})\b', raw_clean, re.IGNORECASE)
            or re.match(r'^(\d{6,9})$', raw_clean)
        )
        if pmid_match:
            pmid = pmid_match.group(1)
            return self._fetch_pubmed_id(pmid, raw_clean)

        # 4. Check for DOI
        doi_match = re.search(r'10\.\d{4,9}/[-._;()/:A-Za-z0-9]+', raw_clean)
        if doi_match:
            doi = doi_match.group(0)
            return self._fetch_via_doi_or_unpaywall(doi, raw_clean)

        # 5. Generic Journal / HTML Webpage
        return self._fetch_generic_webpage(raw_clean)

    def check_url_availability(self, raw_input: str) -> Dict[str, Any]:
        """
        Fast preliminary check to see if free full text is available via PMC/Unpaywall
        or whether only an abstract is available, prior to downloading large files.
        """
        raw_clean = raw_input.strip()
        if not raw_clean:
            return {"status": "error", "message": "Empty URL or identifier."}

        # 1. Direct PDF URL
        if raw_clean.lower().endswith(".pdf") or ".pdf?" in raw_clean.lower():
            return {
                "status": "success",
                "input_type": "pdf_url",
                "full_text_available": True,
                "is_abstract_only": False,
                "source_type": "Direct PDF Link",
                "message": "Direct PDF link detected (full text available)."
            }

        # 2. PubMed Central (PMC) ID or URL
        pmc_match = re.search(r'PMC(\d+)', raw_clean, re.IGNORECASE)
        if pmc_match:
            pmcid = pmc_match.group(1)
            # Verify if PMC actually allows full-text XML retrieval or if the publisher blocked machine downloads
            try:
                chk_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id={pmcid}&retmode=xml"
                r_chk = _resilient_get(chk_url, timeout=8)
                if r_chk.status_code == 200 and len(r_chk.content) > 1000:
                    if b"<body" in r_chk.content:
                        return {
                            "status": "success",
                            "input_type": "pmc",
                            "pmcid": f"PMC{pmcid}",
                            "full_text_available": True,
                            "is_abstract_only": False,
                            "source_type": "PubMed Central (PMC)",
                            "message": f"Full text is available on PubMed Central (PMC{pmcid}) via PubMed API."
                        }
                    else:
                        # Publisher withheld XML body
                        return {
                            "status": "success",
                            "input_type": "pmc",
                            "pmcid": f"PMC{pmcid}",
                            "full_text_available": False,
                            "is_abstract_only": True,
                            "publisher_blocked": True,
                            "source_type": "PubMed Central (PMC)",
                            "direct_url": f"https://pmc.ncbi.nlm.nih.gov/articles/PMC{pmcid}/",
                            "message": f"The publisher restricts automated full-text downloading for PMC{pmcid}. Manuscript is available to download manually at the link, or you can analyze the official abstract only."
                        }
            except Exception:
                pass

            return {
                "status": "success",
                "input_type": "pmc",
                "pmcid": f"PMC{pmcid}",
                "full_text_available": True,
                "is_abstract_only": False,
                "source_type": "PubMed Central (PMC)",
                "message": f"Full text is available on PubMed Central (PMC{pmcid}) via PubMed API."
            }

        # 3. PubMed (PMID) URL, explicit 'PMID: 12345678', or bare numeric PMID
        # Guard: NEVER match arbitrary 6-9 digit numbers embedded in non-PubMed journal URLs (e.g. jamanetwork.com/.../2844764)
        pmid_match = (
            re.search(r'(?:pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov/pubmed)/(\d+)', raw_clean, re.IGNORECASE)
            or re.search(r'europepmc\.org/(?:article|abstract)/med/(\d+)', raw_clean, re.IGNORECASE)
            or re.search(r'\bPMID[:\s#]+(\d{6,9})\b', raw_clean, re.IGNORECASE)
            or re.match(r'^(\d{6,9})$', raw_clean)
        )
        if pmid_match:
            pmid = pmid_match.group(1)
            return self._check_pubmed_availability(pmid, raw_clean)

        # 4. DOI
        doi_match = re.search(r'10\.\d{4,9}/[-._;()/:A-Za-z0-9]+', raw_clean)
        if doi_match:
            doi = doi_match.group(0)
            return self._check_doi_availability(doi, raw_clean)

        # 5. Generic Webpage
        return {
            "status": "success",
            "input_type": "webpage",
            "full_text_available": True,
            "is_abstract_only": False,
            "source_type": "Webpage",
            "message": "Journal webpage provided. Web article extractor ready."
        }

    def _check_pubmed_availability(self, pmid: str, source_url: str) -> Dict[str, Any]:
        """Query NCBI elink and esummary to verify PMC full-text linkage."""
        try:
            # 1. Query elink.fcgi for direct PMC linkage
            elink_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/elink.fcgi?dbfrom=pubmed&db=pmc&id={pmid}&retmode=json"
            r_elink = _resilient_get(elink_url, timeout=8)
            if r_elink.status_code == 200:
                for ls in r_elink.json().get('linksets', []):
                    for db in ls.get('linksetdbs', []):
                        if db.get('linkname') == 'pubmed_pmc':
                            links = db.get('links', [])
                            if links:
                                pmcid = str(links[0])
                                # Fetch title from esummary
                                title = f"PubMed Article {pmid}"
                                sum_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id={pmid}&retmode=json"
                                r_sum = _resilient_get(sum_url, timeout=6)
                                if r_sum.status_code == 200:
                                    title = r_sum.json().get('result', {}).get(pmid, {}).get('title', title)

                                # Quick check if PMC full-text XML is allowed by publisher
                                try:
                                    chk_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id={pmcid}&retmode=xml"
                                    r_chk = _resilient_get(chk_url, timeout=6)
                                    if r_chk.status_code == 200 and len(r_chk.content) > 1000 and b"<body" not in r_chk.content:
                                        # Publisher withheld XML body
                                        return {
                                            "status": "success",
                                            "input_type": "pubmed",
                                            "pmid": pmid,
                                            "pmcid": f"PMC{pmcid}",
                                            "full_text_available": False,
                                            "is_abstract_only": True,
                                            "publisher_blocked": True,
                                            "direct_url": f"https://pmc.ncbi.nlm.nih.gov/articles/PMC{pmcid}/",
                                            "source_type": "PubMed Central (PMC)",
                                            "title": title,
                                            "message": f"The publisher restricts automated full-text downloading for PMC{pmcid}. Manuscript is available to download manually at the link, or you can analyze the official abstract only."
                                        }
                                except Exception:
                                    pass

                                return {
                                    "status": "success",
                                    "input_type": "pubmed",
                                    "pmid": pmid,
                                    "pmcid": f"PMC{pmcid}",
                                    "full_text_available": True,
                                    "is_abstract_only": False,
                                    "source_type": "PubMed Central (PMC)",
                                    "title": title,
                                    "message": f"Full text is available on PubMed Central (PMC{pmcid}) via PubMed API."
                                }

            # 2. Query esummary for DOI and Unpaywall check
            sum_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id={pmid}&retmode=json"
            r_sum = _resilient_get(sum_url, timeout=8)
            title = f"PubMed Article {pmid}"
            doi = None
            if r_sum.status_code == 200:
                p_data = r_sum.json().get('result', {}).get(pmid, {})
                title = p_data.get('title', title)
                for aid in p_data.get('articleids', []):
                    if aid.get('idtype') == 'doi':
                        doi = aid.get('value')
                        break

            if doi:
                doi_check = self._check_doi_availability(doi, source_url)
                if doi_check.get("full_text_available"):
                    doi_check["pmid"] = pmid
                    doi_check["title"] = title
                    return doi_check

            # 3. Fallback check on Europe PMC Open Access Repository
            epmc_check = self._check_europe_pmc_availability(pmid=pmid, doi=doi or "")
            if epmc_check and epmc_check.get("full_text_available"):
                return epmc_check

            # 4. Paywalled article - retrieve official abstract snippet
            abstract_text = ""
            fetch_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id={pmid}&retmode=xml"
            r_fetch = _resilient_get(fetch_url, timeout=8)
            if r_fetch.status_code == 200:
                root = ET.fromstring(r_fetch.content)
                title_el = root.find('.//ArticleTitle')
                if title_el is not None:
                    title = ''.join(title_el.itertext())
                nodes = root.findall('.//AbstractText')
                abstract_text = "\n\n".join([''.join(n.itertext()) for n in nodes])

            return {
                "status": "success",
                "input_type": "pubmed",
                "pmid": pmid,
                "full_text_available": False,
                "is_abstract_only": True,
                "source_type": "PubMed Registry",
                "title": title,
                "abstract_text": abstract_text[:1500] if abstract_text else "No abstract text in registry.",
                "message": f"This study (PMID {pmid}) is paywalled. No free full-text manuscript was located on PubMed Central (Abstract only)."
            }
        except Exception as e:
            return {"status": "error", "message": f"Error querying PubMed API for PMID {pmid}: {str(e)}"}

    def _check_doi_availability(self, doi: str, source_url: str) -> Dict[str, Any]:
        """Check Unpaywall for open-access PDF of DOI."""
        try:
            unp_url = f"https://api.unpaywall.org/v2/{doi}?email=drbiernd@gmail.com"
            r = requests.get(unp_url, timeout=8)
            if r.status_code == 200:
                data = r.json()
                title = data.get("title", f"DOI: {doi}")
                best_oa = data.get("best_oa_location")
                if best_oa and best_oa.get("url_for_pdf"):
                    return {
                        "status": "success",
                        "input_type": "doi",
                        "full_text_available": True,
                        "is_abstract_only": False,
                        "source_type": "Open Access (Unpaywall)",
                        "doi": doi,
                        "title": title,
                        "message": "Free full-text open access PDF found via Unpaywall."
                    }
        except Exception:
            pass

        # Check Europe PMC via DOI as fallback
        epmc_check = self._check_europe_pmc_availability(doi=doi)
        if epmc_check and epmc_check.get("full_text_available"):
            return epmc_check

        return {
            "status": "success",
            "input_type": "doi",
            "full_text_available": False,
            "is_abstract_only": True,
            "source_type": "Journal Paywall",
            "doi": doi,
            "title": f"DOI: {doi}",
            "message": f"No open-access PDF located for DOI {doi} (Paywalled)."
        }

    def _check_europe_pmc_availability(self, pmid: str = "", doi: str = "") -> Optional[Dict[str, Any]]:
        """Fast preliminary check to see if Europe PMC has free full text for a given PMID or DOI."""
        if not pmid and not doi:
            return None
        query = f"ext_id:{pmid} src:med" if pmid else f"doi:{doi}"
        url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?query={urllib.parse.quote(query)}&resultType=core&format=json"
        try:
            r = _resilient_get(url, headers=self.headers, timeout=10)
            if r.status_code == 200:
                results = r.json().get("resultList", {}).get("result", [])
                if not results and pmid and doi:
                    query = f"doi:{doi}"
                    url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?query={urllib.parse.quote(query)}&resultType=core&format=json"
                    r = _resilient_get(url, headers=self.headers, timeout=10)
                    if r.status_code == 200:
                        results = r.json().get("resultList", {}).get("result", [])
                
                if results:
                    entry = results[0]
                    pmcid = entry.get("pmcid")
                    is_oa = entry.get("isOpenAccess") == "Y"
                    title = entry.get("title", "").rstrip(".")
                    if is_oa and pmcid:
                        return {
                            "status": "success",
                            "input_type": "pubmed" if pmid else "doi",
                            "pmid": pmid or entry.get("pmid", ""),
                            "pmcid": pmcid,
                            "doi": doi or entry.get("doi", ""),
                            "full_text_available": True,
                            "is_abstract_only": False,
                            "source_type": "Europe PMC",
                            "title": title,
                            "message": f"Full text is available on Europe PMC ({pmcid}) via EBI Open Access API."
                        }
                    # Check for direct free PDF link
                    ft_urls = entry.get("fullTextUrlList", {}).get("fullTextUrl", [])
                    for ft in ft_urls:
                        if (ft.get("availability") == "Free" or ft.get("availabilityCode") == "F") and ft.get("documentStyle") == "pdf":
                            link = ft.get("url", "")
                            if link and "europepmc.org/articles" not in link:
                                return {
                                    "status": "success",
                                    "input_type": "pubmed" if pmid else "doi",
                                    "pmid": pmid or entry.get("pmid", ""),
                                    "doi": doi or entry.get("doi", ""),
                                    "full_text_available": True,
                                    "is_abstract_only": False,
                                    "source_type": "Europe PMC",
                                    "title": title,
                                    "message": "Free full-text open access PDF found via Europe PMC repository."
                                }
        except Exception:
            pass
        return None

    def _download_direct_pdf(self, pdf_url: str) -> Dict[str, Any]:
        """Download direct PDF link, validating that the content is genuine PDF binary."""
        try:
            r = requests.get(pdf_url, headers=self.headers, timeout=20)
            if r.status_code == 200 and len(r.content) > 5000:
                # Ensure it is a real PDF (magic bytes %PDF-) and not an HTML anti-bot challenge
                if not r.content.startswith(b"%PDF-"):
                    return {"status": "error", "message": f"URL did not return a valid PDF (received {r.headers.get('content-type', 'HTML/text')})."}
                filename = f"url_paper_{abs(hash(pdf_url)) % 1000000}.pdf"
                path = os.path.join(self.upload_dir, filename)
                with open(path, "wb") as f:
                    f.write(r.content)
                return {
                    "status": "full_text_pdf",
                    "pdf_filename": filename,
                    "is_abstract_only": False,
                    "title": filename,
                    "source_url": pdf_url,
                    "message": "Full-text PDF downloaded successfully."
                }
        except Exception as e:
            pass
        return {"status": "error", "message": f"Could not download PDF from {pdf_url}"}

    def _fetch_pmc_fulltext(self, pmcid_digits: str, source_url: str) -> Dict[str, Any]:
        """Fetch full-text from PubMed Central via official NCBI JATS XML efetch."""
        try:
            url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id={pmcid_digits}&retmode=xml"
            r = _resilient_get(url, timeout=15)
            if r.status_code == 200 and len(r.text) > 1000:
                root = ET.fromstring(r.content)
                
                # Extract title
                title_el = root.find('.//article-title')
                title = ''.join(title_el.itertext()) if title_el is not None else f"PMC{pmcid_digits}"
                
                # Check for full text body
                body = root.find('.//body')
                if body is not None:
                    # Convert structured JATS XML into a clean, searchable PDF
                    filename = f"PMC{pmcid_digits}.pdf"
                    pdf_path = os.path.join(self.upload_dir, filename)
                    self._generate_pdf_from_jats(root, pdf_path, title, default_pmcid=f"PMC{pmcid_digits}")
                    
                    return {
                        "status": "full_text_pdf",
                        "pdf_filename": filename,
                        "is_abstract_only": False,
                        "title": title,
                        "source_url": source_url,
                        "message": f"Full text extracted from PubMed Central (PMC{pmcid_digits})."
                    }
                else:
                    # Body is missing: Publisher restricts XML downloading for this PMC article.
                    # Extract DOI, PMID, journal, authors, and abstract from the XML front matter
                    doi_el = root.find('.//article-id[@pub-id-type=\'doi\']')
                    doi = doi_el.text.strip() if doi_el is not None and doi_el.text else ""
                    
                    pmid_el = root.find('.//article-id[@pub-id-type=\'pmid\']')
                    pmid = pmid_el.text.strip() if pmid_el is not None and pmid_el.text else ""

                    # Attempt resolving open access PDF via Unpaywall / DOI first
                    if doi:
                        oa_res = self._fetch_via_doi_or_unpaywall(doi, source_url)
                        if oa_res.get("status") == "full_text_pdf":
                            oa_res["pmcid"] = f"PMC{pmcid_digits}"
                            if pmid:
                                oa_res["pmid"] = pmid
                            return oa_res

                    # Fallback to Europe PMC
                    epmc_res = self._query_europe_pmc_oa(pmid=pmid, doi=doi)
                    if epmc_res and epmc_res.get("status") == "full_text_pdf":
                        epmc_res["pmcid"] = f"PMC{pmcid_digits}"
                        return epmc_res

                    # Extract metadata for abstract PDF creation
                    j_el = root.find('.//journal-title') or root.find('.//journal-meta//journal-title')
                    journal = ''.join(j_el.itertext()) if j_el is not None else "PubMed Central"

                    authors = []
                    for c in root.findall('.//contrib[@contrib-type=\'author\']'):
                        sn = c.find('.//surname')
                        gn = c.find('.//given-names')
                        if sn is not None and sn.text:
                            name = f"{gn.text} {sn.text}" if gn is not None and gn.text else sn.text
                            authors.append(name)
                    authors_str = ", ".join(authors) if authors else "Not specified"

                    y_el = root.find('.//pub-date/year') or root.find('.//pub-date//year')
                    year = y_el.text.strip() if y_el is not None and y_el.text else "Not specified"

                    meta_dict = {
                        "authors": authors_str,
                        "journal": journal,
                        "year": year,
                        "doi": doi,
                        "pmid": pmid,
                        "pmcid": f"PMC{pmcid_digits}"
                    }

                    abstract_nodes = root.findall('.//abstract//p') or root.findall('.//abstract')
                    abs_parts = [''.join(p.itertext()).strip() for p in abstract_nodes if ''.join(p.itertext()).strip()]
                    abstract_full = "\n\n".join(abs_parts)

                    if not abstract_full and pmid:
                        # Fallback to fetch abstract via PubMed efetch
                        try:
                            fetch_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id={pmid}&retmode=xml"
                            r_fetch = _resilient_get(fetch_url, timeout=8)
                            if r_fetch.status_code == 200:
                                r_root = ET.fromstring(r_fetch.content)
                                p_abs = r_root.findall('.//AbstractText')
                                abs_parts = [''.join(p.itertext()).strip() for p in p_abs if ''.join(p.itertext()).strip()]
                                abstract_full = "\n\n".join(abs_parts)
                        except Exception:
                            pass

                    if abstract_full:
                        filename = f"PMC{pmcid_digits}_abstract.pdf"
                        pdf_path = os.path.join(self.upload_dir, filename)
                        self._create_abstract_pdf(pdf_path, title, abstract_full, meta_dict)

                        return {
                            "status": "abstract_only",
                            "pdf_filename": filename,
                            "is_abstract_only": True,
                            "publisher_blocked": True,
                            "pmcid": f"PMC{pmcid_digits}",
                            "pmid": pmid,
                            "doi": doi,
                            "title": title,
                            "abstract_text": abstract_full,
                            "direct_url": f"https://pmc.ncbi.nlm.nih.gov/articles/PMC{pmcid_digits}/",
                            "source_url": source_url,
                            "message": f"The publisher blocks automated downloading for PMC{pmcid_digits}. Full-text PDF is available at the link, or you can analyze the official abstract."
                        }
        except Exception as e:
            pass
            
        return {"status": "error", "message": f"Could not retrieve full text for PMC{pmcid_digits}."}

    def _fetch_pubmed_id(self, pmid: str, source_url: str) -> Dict[str, Any]:
        """Fetch paper metadata from PubMed; check if PMC full text is linked, otherwise flag abstract."""
        try:
            # 1. Direct NCBI elink check for PubMed Central full-text linkage
            elink_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/elink.fcgi?dbfrom=pubmed&db=pmc&id={pmid}&retmode=json"
            r_elink = _resilient_get(elink_url, timeout=10)
            if r_elink.status_code == 200:
                for ls in r_elink.json().get('linksets', []):
                    for db in ls.get('linksetdbs', []):
                        if db.get('linkname') == 'pubmed_pmc':
                            links = db.get('links', [])
                            if links:
                                pmc_digits = str(links[0])
                                res = self._fetch_pmc_fulltext(pmc_digits, source_url)
                                if res.get("status") in ("full_text_pdf", "abstract_only"):
                                    res["pmid"] = pmid
                                    res["pmcid"] = f"PMC{pmc_digits}"
                                    if res.get("status") == "full_text_pdf":
                                        res["source_type"] = "PMC"
                                        res["message"] = f"Full text verified on PubMed Central (PMC{pmc_digits}) and retrieved via PubMed/NCBI API."
                                    return res

            # 2. Check esummary for DOI and open-access via Unpaywall
            doi = None
            sum_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id={pmid}&retmode=json"
            r_sum = _resilient_get(sum_url, timeout=10)
            if r_sum.status_code == 200:
                data = r_sum.json().get('result', {}).get(pmid, {})
                article_ids = data.get('articleids', [])
                for aid in article_ids:
                    if aid.get('idtype') == 'doi':
                        doi = aid['value']
                        res = self._fetch_via_doi_or_unpaywall(doi, source_url)
                        if res.get("status") == "full_text_pdf":
                            res["pmid"] = pmid
                            return res
                        break

            # 3. Fallback to Europe PMC Open Access Repository
            epmc_res = self._query_europe_pmc_oa(pmid=pmid, doi=doi or "")
            if epmc_res and epmc_res.get("status") == "full_text_pdf":
                epmc_res["source_url"] = source_url
                epmc_res["pmid"] = pmid
                return epmc_res

            # 4. If no free full-text found, fetch the official abstract via efetch
            fetch_url = f"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id={pmid}&retmode=xml"
            r_fetch = _resilient_get(fetch_url, timeout=10)
            if r_fetch.status_code == 200:
                root = ET.fromstring(r_fetch.content)
                title_el = root.find('.//ArticleTitle')
                title = ''.join(title_el.itertext()) if title_el is not None else "PubMed Article"
                
                # Extract Authors
                authors = []
                for a in root.findall('.//Author'):
                    last = a.find('LastName')
                    fore = a.find('ForeName')
                    l_txt = last.text.strip() if last is not None and last.text else ''
                    f_txt = fore.text.strip() if fore is not None and fore.text else ''
                    if l_txt or f_txt:
                        authors.append(f"{f_txt} {l_txt}".strip())
                authors_str = ", ".join(authors) if authors else "Not specified"

                # Extract Journal
                j_el = root.find('.//Journal/Title') or root.find('.//Journal/ISOAbbreviation')
                journal = ''.join(j_el.itertext()).strip() if j_el is not None else "Not specified"

                # Extract Year
                year = ""
                y_el = root.find('.//JournalIssue/PubDate/Year') or root.find('.//ArticleDate/Year') or root.find('.//PubDate/Year')
                if y_el is not None and y_el.text:
                    year = y_el.text.strip()
                if not year:
                    year = "Not specified"

                # Extract DOI
                doi = ""
                for aid in root.findall('.//ArticleId'):
                    if aid.get('IdType') == 'doi' and aid.text:
                        doi = aid.text.strip()

                meta_dict = {
                    "authors": authors_str,
                    "journal": journal,
                    "year": year,
                    "doi": doi,
                    "pmid": pmid
                }
                
                abstract_nodes = root.findall('.//AbstractText')
                abstract_parts = []
                for node in abstract_nodes:
                    label = node.get('Label')
                    text = ''.join(node.itertext())
                    if label:
                        abstract_parts.append(f"{label}: {text}")
                    else:
                        abstract_parts.append(text)
                abstract_full = "\n\n".join(abstract_parts)
                
                if abstract_full:
                    # Create an abstract PDF representation
                    filename = f"PubMed_{pmid}_abstract.pdf"
                    pdf_path = os.path.join(self.upload_dir, filename)
                    self._create_abstract_pdf(pdf_path, title, abstract_full, meta_dict)
                    
                    return {
                        "status": "abstract_only",
                        "pdf_filename": filename,
                        "is_abstract_only": True,
                        "title": title,
                        "pmid": pmid,
                        "abstract_text": abstract_full,
                        "source_url": source_url,
                        "message": f"This study (PMID {pmid}) is paywalled. No free full-text was located on PubMed Central (Abstract only)."
                    }
        except Exception as e:
            pass

        return {"status": "error", "message": f"Could not retrieve paper or abstract for PMID {pmid}."}

    def _fetch_via_doi_or_unpaywall(self, doi: str, source_url: str) -> Dict[str, Any]:
        """Query Unpaywall API to resolve open access PDF across all institutional repository locations, falling back to Europe PMC."""
        try:
            unpaywall_url = f"https://api.unpaywall.org/v2/{doi}?email=drbiernd@gmail.com"
            r = requests.get(unpaywall_url, timeout=10)
            if r.status_code == 200:
                data = r.json()
                title = data.get("title", f"DOI: {doi}")

                # Collect all open access PDF candidates across institutional repositories and preprint mirrors
                pdf_candidates = []
                best_oa = data.get("best_oa_location")
                if best_oa and best_oa.get("url_for_pdf"):
                    pdf_candidates.append(best_oa["url_for_pdf"])

                for loc in data.get("oa_locations", []):
                    u = loc.get("url_for_pdf")
                    if u and u not in pdf_candidates:
                        pdf_candidates.append(u)

                # Try each candidate until a valid PDF binary is downloaded
                for pdf_link in pdf_candidates:
                    pdf_res = self._download_direct_pdf(pdf_link)
                    if pdf_res.get("status") == "full_text_pdf":
                        pdf_res["title"] = title
                        return pdf_res
        except Exception:
            pass

        # Fallback to OpenAlex (aggregates repository / preprint / author-deposited locations)
        try:
            oa_res = self._fetch_via_openalex(doi)
            if oa_res and oa_res.get("status") == "full_text_pdf":
                oa_res["source_url"] = source_url
                return oa_res
        except Exception:
            pass

        # Fallback to Europe PMC via DOI
        try:
            epmc_res = self._query_europe_pmc_oa(doi=doi)
            if epmc_res and epmc_res.get("status") == "full_text_pdf":
                epmc_res["source_url"] = source_url
                return epmc_res
        except Exception:
            pass

        return {"status": "error", "message": f"Could not find open access PDF for DOI: {doi}"}

    def _fetch_via_openalex(self, doi: str) -> Optional[Dict[str, Any]]:
        """Query OpenAlex for every known open-access location of a DOI and download the first valid PDF."""
        url = f"https://api.openalex.org/works/doi:{doi}?mailto=drbiernd@gmail.com"
        r = requests.get(url, timeout=10)
        if r.status_code != 200:
            return None
        data = r.json()
        title = data.get("title") or f"DOI: {doi}"

        candidates = []
        best = data.get("best_oa_location") or {}
        if best.get("pdf_url"):
            candidates.append(best["pdf_url"])
        for loc in data.get("locations", []):
            if loc.get("is_oa") and loc.get("pdf_url") and loc["pdf_url"] not in candidates:
                candidates.append(loc["pdf_url"])

        for pdf_link in candidates:
            pdf_res = self._download_direct_pdf(pdf_link)
            if pdf_res.get("status") == "full_text_pdf":
                pdf_res["title"] = title
                pdf_res["message"] = "Full-text PDF located via OpenAlex open-access index."
                return pdf_res
        return None

    def _query_europe_pmc_oa(self, pmid: str = "", doi: str = "") -> Optional[Dict[str, Any]]:
        """
        Query Europe PMC REST API as an Open Access fallback when NCBI reports an article is paywalled.
        Retrieves full JATS XML or direct open access PDF and renders it into a coordinate-indexable PDF.
        """
        if not pmid and not doi:
            return None
            
        query = f"ext_id:{pmid} src:med" if pmid else f"doi:{doi}"
        url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?query={urllib.parse.quote(query)}&resultType=core&format=json"
        
        try:
            r = _resilient_get(url, headers=self.headers, timeout=12)
            if r.status_code != 200:
                # If PMID query failed, try DOI if provided
                if pmid and doi:
                    query = f"doi:{doi}"
                    url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?query={urllib.parse.quote(query)}&resultType=core&format=json"
                    r = _resilient_get(url, headers=self.headers, timeout=12)
                    if r.status_code != 200:
                        return None
                else:
                    return None
                    
            data = r.json()
            results = data.get("resultList", {}).get("result", [])
            if not results and pmid and doi and not query.startswith("doi:"):
                # Try DOI query fallback
                query = f"doi:{doi}"
                url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/search?query={urllib.parse.quote(query)}&resultType=core&format=json"
                r = _resilient_get(url, headers=self.headers, timeout=12)
                if r.status_code == 200:
                    results = r.json().get("resultList", {}).get("result", [])
                    
            if not results:
                return None
                
            entry = results[0]
            pmcid = entry.get("pmcid")
            is_oa = entry.get("isOpenAccess") == "Y"
            title = entry.get("title", "").rstrip(".")
            if not title:
                title = f"Europe PMC Article {pmid or doi}"
                
            # Path A: If PMCID is present and open access, fetch fullTextXML and convert to PDF via _generate_pdf_from_jats
            if pmcid and is_oa:
                xml_url = f"https://www.ebi.ac.uk/europepmc/webservices/rest/{pmcid}/fullTextXML"
                try:
                    xr = _resilient_get(xml_url, headers=self.headers, timeout=15)
                    if xr.status_code == 200 and len(xr.content) > 1000:
                        root = ET.fromstring(xr.content)
                        body = root.find('.//body')
                        if body is not None:
                            filename = f"EPMC_{pmcid}.pdf"
                            pdf_path = os.path.join(self.upload_dir, filename)
                            self._generate_pdf_from_jats(root, pdf_path, title, default_pmcid=pmcid)
                            return {
                                "status": "full_text_pdf",
                                "pdf_filename": filename,
                                "is_abstract_only": False,
                                "title": title,
                                "pmcid": pmcid,
                                "pmid": pmid or entry.get("pmid", ""),
                                "doi": doi or entry.get("doi", ""),
                                "source_type": "Europe PMC",
                                "message": f"Full text extracted from Europe PMC ({pmcid})."
                            }
                except Exception:
                    pass

            # Path B: Check fullTextUrlList for direct open access PDF
            ft_urls = entry.get("fullTextUrlList", {}).get("fullTextUrl", [])
            for ft in ft_urls:
                avail = ft.get("availability", "")
                avail_code = ft.get("availabilityCode", "")
                doc_style = ft.get("documentStyle", "")
                pdf_link = ft.get("url", "")
                if (avail == "Free" or avail_code == "F") and doc_style == "pdf" and pdf_link:
                    # Do not scrape europepmc.org HTML viewer directly to avoid bot blocks
                    if "europepmc.org/articles" in pdf_link:
                        continue
                    try:
                        pdf_res = self._download_direct_pdf(pdf_link)
                        if pdf_res.get("status") == "full_text_pdf":
                            pdf_res["title"] = title
                            pdf_res["source_type"] = "Europe PMC (Open Access)"
                            pdf_res["pmid"] = pmid or entry.get("pmid", "")
                            pdf_res["doi"] = doi or entry.get("doi", "")
                            pdf_res["message"] = f"Full text PDF retrieved via Europe PMC link: {pdf_link}"
                            return pdf_res
                    except Exception:
                        pass
        except Exception:
            pass
            
        return None

    def _fetch_generic_webpage(self, webpage_url: str) -> Dict[str, Any]:
        """Scrape webpage and detect whether full text or only abstract is present."""
        try:
            r = requests.get(webpage_url, headers=self.headers, timeout=12)
            if r.status_code != 200:
                # If a publisher blocks direct server access (403/401/406), check OpenAlex public metadata index by landing URL
                if r.status_code in (401, 403, 406, 429):
                    try:
                        oa_r = requests.get(
                            "https://api.openalex.org/works",
                            params={"filter": f"primary_location.landing_page_url:{webpage_url}", "mailto": "drbiernd@gmail.com"},
                            timeout=8
                        )
                        if oa_r.status_code == 200:
                            oa_results = oa_r.json().get("results", [])
                            if oa_results:
                                work = oa_results[0]
                                ids = work.get("ids") or {}
                                pmid_url = ids.get("pmid") or ""
                                doi_url = work.get("doi") or ids.get("doi") or ""
                                m_pmid = re.search(r'(\d+)$', pmid_url)
                                if m_pmid:
                                    return self._fetch_pubmed_id(m_pmid.group(1), webpage_url)
                                m_doi = re.search(r'(10\.\d{4,9}/[^\s]+)', doi_url)
                                if m_doi:
                                    return self._fetch_via_doi_or_unpaywall(m_doi.group(1), webpage_url)
                    except Exception:
                        pass
                    host = urllib.parse.urlparse(webpage_url).netloc or "this publisher"
                    return {
                        "status": "error",
                        "message": f"Publisher ({host}) blocks automated webpage access (HTTP {r.status_code}). Please paste the paper's PubMed URL, PMID, PMCID, or DOI instead, or upload the PDF directly."
                    }
                return {"status": "error", "message": f"Webpage returned status {r.status_code}."}
                
            soup = BeautifulSoup(r.text, 'html.parser')
            
            # Check for direct PDF links in meta tags
            meta_pdf = soup.find('meta', {'name': re.compile(r'citation_pdf_url', re.I)})
            if meta_pdf and meta_pdf.get('content'):
                pdf_res = self._download_direct_pdf(meta_pdf['content'])
                if pdf_res.get("status") == "full_text_pdf":
                    return pdf_res

            title = soup.title.string.strip() if soup.title else "Web Article"
            
            # Extract meta tags for bibliographic info
            authors_meta = [m['content'] for m in soup.find_all('meta', {'name': re.compile(r'citation_author', re.I)}) if m.get('content')]
            j_meta = soup.find('meta', {'name': re.compile(r'citation_journal_title', re.I)})
            d_meta = soup.find('meta', {'name': re.compile(r'citation_publication_date|citation_date', re.I)})
            doi_meta = soup.find('meta', {'name': re.compile(r'citation_doi', re.I)})
            
            web_meta = {
                "authors": ", ".join(authors_meta) if authors_meta else "Not specified",
                "journal": j_meta['content'] if j_meta and j_meta.get('content') else "Web Publication",
                "year": d_meta['content'][:4] if d_meta and d_meta.get('content') else "",
                "doi": doi_meta['content'] if doi_meta and doi_meta.get('content') else "",
                "pmid": ""
            }

            # Extract main article or body text, preserving HTML tables as pipe-delimited rows
            article_body = soup.find('article') or soup.find('main') or soup.body
            if article_body:
                for tbl in article_body.find_all('table'):
                    rows = []
                    for tr in tbl.find_all('tr'):
                        cells = [" ".join(c.get_text(" ", strip=True).split()) for c in tr.find_all(['th', 'td'])]
                        if any(cells):
                            rows.append(" | ".join(cells))
                    if rows:
                        tbl.replace_with(soup.new_string("\n\n" + "\n".join(rows) + "\n\n"))
            all_text = article_body.get_text(separator="\n\n") if article_body else ""
            words = all_text.split()
            
            # If word count > 1800, likely full text HTML
            if len(words) > 1800:
                filename = f"html_paper_{abs(hash(webpage_url)) % 1000000}.pdf"
                pdf_path = os.path.join(self.upload_dir, filename)
                self._create_text_pdf(pdf_path, title, all_text, web_meta)
                return {
                    "status": "full_text_pdf",
                    "pdf_filename": filename,
                    "is_abstract_only": False,
                    "title": title,
                    "source_url": webpage_url,
                    "message": "Full-text article extracted from webpage."
                }
            else:
                # Likely an abstract page / paywalled manuscript
                filename = f"abstract_{abs(hash(webpage_url)) % 1000000}.pdf"
                pdf_path = os.path.join(self.upload_dir, filename)
                self._create_abstract_pdf(pdf_path, title, all_text[:3000], web_meta)
                return {
                    "status": "abstract_only",
                    "pdf_filename": filename,
                    "is_abstract_only": True,
                    "title": title,
                    "abstract_text": all_text[:2000],
                    "source_url": webpage_url,
                    "message": "This webpage appears to contain an abstract only (full manuscript may be behind a paywall)."
                }
        except Exception as e:
            return {"status": "error", "message": f"Failed to access webpage: {str(e)}"}

    @staticmethod
    def normalize_for_pdf_rendering(text: str) -> str:
        """Normalize typography, non-standard whitespace, directional quotes, and Greek/math symbols for standard PDF fonts."""
        if not text:
            return ""
        # 1. Unicode spaces (thin space, hair space, non-breaking space, etc.)
        text = re.sub(r'[\u2000-\u200B\u202F\u205F\u00A0]', ' ', text)
        # 2. Dashes and hyphens (en-dash, em-dash, minus, figure dash) -> standard ASCII '-'
        text = re.sub(r'[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]', '-', text)
        # 3. Directional quotes and apostrophes -> standard ASCII ' and "
        text = re.sub(r'[\u2018\u2019\u201B\u2032]', "'", text)
        text = re.sub(r'[\u201C\u201D\u201E\u201F\u2033]', '"', text)
        # 4. Mathematical comparisons and operators
        math_map = {
            '≤': '<=',
            '≥': '>=',
            '≠': '!=',
            '≈': '~',
            '×': 'x',
            '÷': '/',
            '·': '*',
            '±': '+/-',
            '‰': 'permil'
        }
        for orig, repl in math_map.items():
            text = text.replace(orig, repl)
        # 5. Greek letters commonly used in statistical and medical publications
        greek_map = {
            'χ': 'Chi',
            'Χ': 'Chi',
            'α': 'alpha',
            'Α': 'Alpha',
            'β': 'beta',
            'Β': 'Beta',
            'γ': 'gamma',
            'Γ': 'Gamma',
            'δ': 'delta',
            'Δ': 'Delta',
            'ε': 'epsilon',
            'κ': 'kappa',
            'λ': 'lambda',
            'μ': 'u',
            'ν': 'nu',
            'ρ': 'rho',
            'σ': 'sigma',
            'Σ': 'Sigma',
            'τ': 'tau',
            'θ': 'theta',
            'ω': 'omega',
            'Ω': 'Omega'
        }
        for grk, eng in greek_map.items():
            text = text.replace(grk, eng)
        return text

    def _generate_pdf_from_jats(self, root: ET.Element, output_path: str, title: str, default_pmcid: str = ""):
        """Construct a clean, coordinate-indexable PDF from PubMed Central / Europe PMC JATS XML with full bibliographic header."""
        doc = pymupdf.open()
        
        # 1. Extract Full Bibliographic Metadata from JATS XML
        title_el = root.find('.//front//article-title') or root.find('.//article-title')
        if title_el is not None:
            clean_title = ''.join(title_el.itertext()).strip()
            if clean_title:
                title = clean_title
        title = self.normalize_for_pdf_rendering(title)

        authors = []
        for contrib in root.findall('.//contrib'):
            if contrib.get('contrib-type') == 'author':
                name_el = contrib.find('name')
                if name_el is not None:
                    sur = name_el.find('surname')
                    giv = name_el.find('given-names')
                    s_txt = sur.text.strip() if sur is not None and sur.text else ''
                    g_txt = giv.text.strip() if giv is not None and giv.text else ''
                    if s_txt or g_txt:
                        authors.append(f"{g_txt} {s_txt}".strip())
                else:
                    # Support string-name dialect in Europe PMC / preprint conversions
                    str_name = contrib.find('string-name')
                    if str_name is not None:
                        s_name = ''.join(str_name.itertext()).strip()
                        if s_name:
                            authors.append(s_name)
        authors_str = self.normalize_for_pdf_rendering(", ".join(authors) if authors else "Not specified")

        j_el = root.find('.//journal-title') or root.find('.//journal-meta//journal-title')
        if j_el is None:
            for jid in root.findall('.//journal-id'):
                if jid.text:
                    j_el = jid
                    break
        journal = self.normalize_for_pdf_rendering(''.join(j_el.itertext()).strip() if j_el is not None else "Not specified")

        year = ""
        for pd in root.findall('.//pub-date'):
            y_node = pd.find('year')
            if y_node is not None and y_node.text:
                year = y_node.text.strip()
                break
            str_date = pd.find('string-date')
            if str_date is not None and str_date.text:
                m = re.search(r'\b(19\d\d|20\d\d)\b', str_date.text)
                if m:
                    year = m.group(1)
                    break
        if not year:
            year = "Not specified"

        doi = ""
        pmid = ""
        pmcid = default_pmcid
        for aid in root.findall('.//article-id'):
            id_type = (aid.get('pub-id-type') or "").strip().lower()
            val = ''.join(aid.itertext()).strip() if aid.text is not None else ""
            if not val:
                val = (aid.text or "").strip()
            if id_type == 'doi' and val:
                doi = val
            elif id_type == 'pmid' and val:
                pmid = val
            elif id_type in ('pmc', 'pmcid') and val:
                pmcid = f"PMC{val}" if not val.upper().startswith("PMC") else val

        # Collect sections
        sections = []
        abstract_el = root.find('.//front//abstract') or root.find('.//abstract')
        if abstract_el is not None:
            abstract_sec_texts = []
            sec_nodes = abstract_el.findall('.//sec') or abstract_el.findall('.//abstract-sec')
            if sec_nodes:
                for s in sec_nodes:
                    s_title = self.normalize_for_pdf_rendering(s.findtext('title') or "")
                    s_paras = [self.normalize_for_pdf_rendering("".join(p.itertext()).strip()) for p in s.findall('.//p')]
                    p_text = "\n\n".join(filter(None, s_paras))
                    if s_title and p_text:
                        abstract_sec_texts.append(f"{s_title}: {p_text}")
                    elif p_text:
                        abstract_sec_texts.append(p_text)
            if not abstract_sec_texts:
                p_nodes = abstract_el.findall('.//p')
                if p_nodes:
                    for p in p_nodes:
                        t = self.normalize_for_pdf_rendering("".join(p.itertext()).strip())
                        if t:
                            abstract_sec_texts.append(t)
            if not abstract_sec_texts:
                abstract_sec_texts = [self.normalize_for_pdf_rendering("".join(abstract_el.itertext()).strip())]
            
            sections.append(("Abstract", "\n\n".join(filter(None, abstract_sec_texts))))
            
        def _format_table_wrap(tw: ET.Element) -> str:
            """Format a JATS <table-wrap> element into readable text rows with caption and footnotes."""
            lbl_el = tw.find('label')
            cap_el = tw.find('caption')
            lbl = self.normalize_for_pdf_rendering(" ".join("".join(lbl_el.itertext()).split())) if lbl_el is not None else ""
            cap = self.normalize_for_pdf_rendering(" ".join("".join(cap_el.itertext()).split())) if cap_el is not None else ""
            header_line = f"{lbl} {cap}".strip() if (lbl or cap) else "Table"

            row_lines = [header_line]
            for tr in tw.findall('.//tr'):
                cells = [
                    self.normalize_for_pdf_rendering(" ".join("".join(c.itertext()).split()))
                    for c in tr if c.tag in ('th', 'td')
                ]
                if any(cells):
                    row_lines.append(" | ".join(cells))

            foot_el = tw.find('table-wrap-foot')
            if foot_el is not None:
                foot_txt = self.normalize_for_pdf_rendering(" ".join("".join(foot_el.itertext()).split()))
                if foot_txt:
                    row_lines.append(foot_txt)
            return "\n".join(row_lines)

        seen_tables = set()

        def _collect_sec(sec_el: ET.Element):
            sec_title_el = sec_el.find('title')
            sec_title = self.normalize_for_pdf_rendering("".join(sec_title_el.itertext()).strip()) if sec_title_el is not None else ""
            direct_p = [self.normalize_for_pdf_rendering(" ".join("".join(p.itertext()).split())) for p in sec_el.findall('./p')]
            direct_p = [p for p in direct_p if p]
            direct_tables = []
            for tw in sec_el.findall('./table-wrap'):
                if id(tw) not in seen_tables:
                    seen_tables.add(id(tw))
                    direct_tables.append(_format_table_wrap(tw))
            child_secs = sec_el.findall('./sec') or sec_el.findall('./section')

            blocks = direct_p + direct_tables
            if blocks:
                sections.append((sec_title or "Section", "\n\n".join(blocks)))
            elif sec_title and child_secs:
                sections.append((sec_title, ""))

            for child in child_secs:
                _collect_sec(child)

        body = root.find('.//body')
        if body is not None:
            # Check for direct child paragraphs before any sections
            direct_paras = [self.normalize_for_pdf_rendering(" ".join("".join(p.itertext()).split())) for p in body.findall('./p')]
            direct_paras = [p for p in direct_paras if p]
            if direct_paras:
                sections.append(("Introduction", "\n\n".join(direct_paras)))

            top_secs = body.findall('./sec') or body.findall('./section')
            if top_secs:
                for sec in top_secs:
                    _collect_sec(sec)
            elif not direct_paras:
                # Dialect fallback: if no <sec> or direct <p> tags, gather any descendant <p> in body
                fallback_paras = [self.normalize_for_pdf_rendering(" ".join("".join(p.itertext()).split())) for p in body.findall('.//p')]
                fallback_paras = [p for p in fallback_paras if p]
                if fallback_paras:
                    sections.append(("Main Text", "\n\n".join(fallback_paras)))

        # Capture any floating <table-wrap> elements (e.g., in <floats-group> or <back>) not already emitted inline
        floating_tables = []
        for tw in root.findall('.//table-wrap'):
            if id(tw) not in seen_tables:
                seen_tables.add(id(tw))
                floating_tables.append(_format_table_wrap(tw))
        if floating_tables:
            sections.append(("Results Tables", "\n\n".join(floating_tables)))

        # Render sections across PDF pages with guaranteed-fit recursive pagination
        state = {"page": doc.new_page(width=595, height=842), "y": 45.0}
        current_page = state["page"]
        
        # 1. Header Box / Title
        t_lines = max(1, len(title) // 65 + 1)
        t_h = t_lines * 16.0 + 8.0
        current_page.insert_textbox(pymupdf.Rect(50, state["y"], 545, state["y"] + t_h), title, fontsize=12, fontname="helv", color=(0.1, 0.2, 0.4))
        state["y"] += t_h + 4.0
        
        # 2. Authors
        a_lines = max(1, len(f"Authors: {authors_str}") // 80 + 1)
        a_h = a_lines * 13.0 + 8.0
        current_page.insert_textbox(pymupdf.Rect(50, state["y"], 545, state["y"] + a_h), f"Authors: {authors_str}", fontsize=8.5, fontname="helv", color=(0.2, 0.2, 0.2))
        state["y"] += a_h + 4.0
        
        # 3. Journal & Year
        current_page.insert_text(pymupdf.Point(50, state["y"]), f"Journal: {journal} | Year: {year}", fontsize=8.5, fontname="helv", color=(0.25, 0.25, 0.25))
        state["y"] += 16.0
        
        # 4. DOI, PMID, PMC
        id_parts = []
        if doi:
            id_parts.append(f"DOI: {doi}")
        if pmid:
            id_parts.append(f"PMID: {pmid}")
        if pmcid:
            id_parts.append(f"PMC: {pmcid}")
        id_line = " | ".join(id_parts) if id_parts else "Source: PubMed Central"
        current_page.insert_text(pymupdf.Point(50, state["y"]), id_line, fontsize=8.0, fontname="helv", color=(0.35, 0.35, 0.35))
        state["y"] += 22.0
        
        # Divider line
        current_page.draw_line(pymupdf.Point(50, state["y"]), pymupdf.Point(545, state["y"]), color=(0.8, 0.8, 0.8), width=0.75)
        state["y"] += 18.0
        
        for sec_name, content in sections:
            # Section header
            if state["y"] > 750:
                state["page"] = doc.new_page(width=595, height=842)
                state["y"] = 50.0
            hdr_rect = pymupdf.Rect(50, state["y"], 545, state["y"] + 36)
            hdr_rc = state["page"].insert_textbox(hdr_rect, sec_name.upper(), fontsize=10, fontname="helv", color=(0.2, 0.4, 0.7))
            state["y"] += ((hdr_rect.y1 - hdr_rect.y0) - max(0.0, hdr_rc)) + 8.0
            
            # Paragraphs / Tables
            if not content:
                continue
            for para in content.split("\n\n"):
                p_clean = self.normalize_for_pdf_rendering(para.strip())
                if not p_clean:
                    continue
                is_table_block = (" | " in p_clean and "\n" in p_clean)
                self._write_block_paginated(doc, state, p_clean, fontsize=8.0 if is_table_block else 9.5)
                
        doc.save(output_path)
        doc.close()

    @staticmethod
    def _advance_y_after_textbox(page: pymupdf.Page, rect: pymupdf.Rect, rc: float, gap: float) -> float:
        """
        Compute the next vertical cursor y after insert_textbox().
        PyMuPDF's rc can slightly underestimate the rendered glyph bottom for multi-line
        wrapped table blocks; measuring the actual rendered block bottom prevents text
        collisions and guarantees consistent inter-paragraph spacing for the indexer.
        """
        estimated_y1 = rect.y0 + ((rect.y1 - rect.y0) - rc)
        actual_y1 = estimated_y1
        try:
            for b in page.get_text("blocks"):
                if b[1] >= rect.y0 - 2.0 and b[3] <= rect.y1 + 20.0:
                    if b[3] > actual_y1:
                        actual_y1 = float(b[3])
        except Exception:
            pass
        return actual_y1 + gap

    def _write_block_paginated(
        self,
        doc: pymupdf.Document,
        state: Dict[str, Any],
        text_block: str,
        fontsize: float = 9.5,
        color: tuple = (0, 0, 0),
        table_cont_prefix: str = ""
    ) -> None:
        """
        Render text_block into doc using PyMuPDF insert_textbox with guaranteed fit.
        If a block exceeds a full page (e.g. a 100-row table with short rows), recursively
        halves by line/sentence/word until every chunk renders with rc >= 0 (zero dropped rows).
        """
        if not text_block or not text_block.strip():
            return

        gap = 16.0 if fontsize <= 8.5 else 14.0

        if state["y"] > 760:
            state["page"] = doc.new_page(width=595, height=842)
            state["y"] = 50.0

        rect = pymupdf.Rect(50, state["y"], 545, 800)
        rc = state["page"].insert_textbox(rect, text_block, fontsize=fontsize, fontname="helv", color=color)
        if rc >= 0:
            state["y"] = self._advance_y_after_textbox(state["page"], rect, rc, gap=gap)
            return

        # Did not fit in remaining space on current page: retry at top of a fresh page
        if state["y"] > 55.0:
            state["page"] = doc.new_page(width=595, height=842)
            state["y"] = 50.0
            rect = pymupdf.Rect(50, state["y"], 545, 800)
            rc = state["page"].insert_textbox(rect, text_block, fontsize=fontsize, fontname="helv", color=color)
            if rc >= 0:
                state["y"] = self._advance_y_after_textbox(state["page"], rect, rc, gap=gap)
                return

        # Block is taller than an entire A4 page: split in half cleanly and recurse
        if "\n" in text_block:
            lines = text_block.split("\n")
            if len(lines) > 1:
                # Preserve Table N (continued) label across split table pages so indexer merges them
                cont_prefix = table_cont_prefix
                if not cont_prefix:
                    m_tbl = re.match(r'^((?:Table|TABLE)\s*(?:\d+[A-Za-z]?|[IVXLCDM]+))\b', lines[0].strip())
                    if m_tbl:
                        cont_prefix = f"{m_tbl.group(1)} (continued)"
                mid = len(lines) // 2
                first_half = "\n".join(lines[:mid])
                second_half = "\n".join(lines[mid:])
                if cont_prefix and not second_half.lstrip().startswith(cont_prefix):
                    second_half = f"{cont_prefix}\n{second_half}"
                self._write_block_paginated(doc, state, first_half, fontsize=fontsize, color=color, table_cont_prefix=cont_prefix)
                self._write_block_paginated(doc, state, second_half, fontsize=fontsize, color=color, table_cont_prefix=cont_prefix)
                return

        sentences = re.split(r'(?<=[.!?])\s+', text_block)
        if len(sentences) > 1:
            mid = len(sentences) // 2
            self._write_block_paginated(doc, state, " ".join(sentences[:mid]), fontsize=fontsize, color=color)
            self._write_block_paginated(doc, state, " ".join(sentences[mid:]), fontsize=fontsize, color=color)
            return

        words = text_block.split()
        if len(words) > 1:
            mid = len(words) // 2
            self._write_block_paginated(doc, state, " ".join(words[:mid]), fontsize=fontsize, color=color)
            self._write_block_paginated(doc, state, " ".join(words[mid:]), fontsize=fontsize, color=color)
            return

        if len(text_block) > 120:
            mid = len(text_block) // 2
            self._write_block_paginated(doc, state, text_block[:mid], fontsize=fontsize, color=color)
            self._write_block_paginated(doc, state, text_block[mid:], fontsize=fontsize, color=color)
            return

        # Ultimate fallback for a tiny unbreakable token
        state["page"].insert_text(pymupdf.Point(50, state["y"] + fontsize), text_block, fontsize=fontsize, fontname="helv", color=color)
        state["y"] += fontsize + 10.0

    def _create_abstract_pdf(self, output_path: str, title: str, abstract_text: str, metadata: Any = None):
        """Generate a clean single-page PDF containing the abstract and complete bibliographic metadata."""
        if isinstance(metadata, str):
            metadata = {"journal": metadata}
        elif metadata is None:
            metadata = {}
            
        title = self.normalize_for_pdf_rendering(title)
        abstract_text = self.normalize_for_pdf_rendering(abstract_text)
        doc = pymupdf.open()
        page = doc.new_page(width=595, height=842)
        
        y = 45.0
        page.insert_text(pymupdf.Point(50, y), "[ABSTRACT-ONLY EVALUATION]", fontsize=9.5, fontname="helv", color=(0.8, 0.2, 0.1))
        y += 20.0
        
        # Title Box
        t_lines = max(1, len(title) // 65 + 1)
        t_h = t_lines * 16.0 + 8.0
        page.insert_textbox(pymupdf.Rect(50, y, 545, y + t_h), title, fontsize=12, fontname="helv", color=(0.1, 0.2, 0.4))
        y += t_h + 4.0
        
        # Authors
        authors = self.normalize_for_pdf_rendering(str(metadata.get("authors", "Not specified")))
        a_lines = max(1, len(f"Authors: {authors}") // 80 + 1)
        a_h = a_lines * 13.0 + 8.0
        page.insert_textbox(pymupdf.Rect(50, y, 545, y + a_h), f"Authors: {authors}", fontsize=8.5, fontname="helv", color=(0.2, 0.2, 0.2))
        y += a_h + 4.0
        
        # Journal & Year
        journal = self.normalize_for_pdf_rendering(str(metadata.get("journal", "Not specified")))
        year = metadata.get("year", "Not specified")
        page.insert_text(pymupdf.Point(50, y), f"Journal: {journal} | Year: {year}", fontsize=8.5, fontname="helv", color=(0.25, 0.25, 0.25))
        y += 16.0
        
        # DOI / PMID
        doi = metadata.get("doi", "")
        pmid = metadata.get("pmid", "")
        id_parts = []
        if doi:
            id_parts.append(f"DOI: {doi}")
        if pmid:
            id_parts.append(f"PMID: {pmid}")
        id_line = " | ".join(id_parts) if id_parts else "Source: PubMed"
        page.insert_text(pymupdf.Point(50, y), id_line, fontsize=8.0, fontname="helv", color=(0.35, 0.35, 0.35))
        y += 22.0
        
        # Divider line
        page.draw_line(pymupdf.Point(50, y), pymupdf.Point(545, y), color=(0.8, 0.8, 0.8), width=0.75)
        y += 18.0
        
        page.insert_text(pymupdf.Point(50, y), "ABSTRACT", fontsize=10.5, fontname="helv", color=(0.2, 0.3, 0.6))
        y += 18.0
        
        rect = pymupdf.Rect(50, y, 545, 800)
        page.insert_textbox(rect, abstract_text, fontsize=9.5, fontname="helv")
        
        doc.save(output_path)
        doc.close()

    def _create_text_pdf(self, output_path: str, title: str, full_text: str, metadata: Any = None):
        """Convert scraped full text to readable PDF with bibliographic header."""
        if isinstance(metadata, str):
            metadata = {"journal": metadata}
        elif metadata is None:
            metadata = {}

        title = self.normalize_for_pdf_rendering(title)
        doc = pymupdf.open()
        paragraphs = [self.normalize_for_pdf_rendering(p.strip()) for p in full_text.split("\n\n") if len(p.strip()) > 30]
        
        state = {"page": doc.new_page(width=595, height=842), "y": 45.0}
        page = state["page"]
        page.insert_textbox(pymupdf.Rect(50, state["y"], 545, state["y"] + 42), title, fontsize=12, fontname="helv", color=(0.1, 0.2, 0.4))
        state["y"] += 46.0
        
        authors = self.normalize_for_pdf_rendering(str(metadata.get("authors", "")))
        if authors:
            page.insert_textbox(pymupdf.Rect(50, state["y"], 545, state["y"] + 30), f"Authors: {authors}", fontsize=8.5, fontname="helv", color=(0.2, 0.2, 0.2))
            state["y"] += 32.0
            
        journal = self.normalize_for_pdf_rendering(str(metadata.get("journal", "")))
        year = metadata.get("year", "")
        if journal or year:
            page.insert_text(pymupdf.Point(50, state["y"]), f"Journal: {journal or 'Web Publication'} | Year: {year or 'N/A'}", fontsize=8.5, fontname="helv", color=(0.25, 0.25, 0.25))
            state["y"] += 18.0
            
        doi = metadata.get("doi", "")
        if doi:
            page.insert_text(pymupdf.Point(50, state["y"]), f"DOI: {doi}", fontsize=8.0, fontname="helv", color=(0.35, 0.35, 0.35))
            state["y"] += 20.0
            
        page.draw_line(pymupdf.Point(50, state["y"]), pymupdf.Point(545, state["y"]), color=(0.8, 0.8, 0.8), width=0.75)
        state["y"] += 18.0
        
        for p in paragraphs:
            is_table_block = (" | " in p and "\n" in p)
            self._write_block_paginated(doc, state, p, fontsize=8.0 if is_table_block else 9.5)
            
        doc.save(output_path)
        doc.close()
