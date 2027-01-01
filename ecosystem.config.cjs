module.exports = {
  apps: [
    {
      name: "fact",
      version: "1.0.0",
      script: "venv/bin/python",
      args: "-m uvicorn src.api.server:app --host 127.0.0.1 --port 3008 --workers 2 --timeout-worker-healthcheck 120",
      cwd: "/var/www/fact",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "2G",
      env: {
        PORT: 3008,
        PYTHONPATH: ".",
        ENVIRONMENT: "production",
        GEMINI_APPRAISAL_THINKING_LEVEL: "low",
        GEMINI_SEARCH_BASE_THINKING_LEVEL: "low",
        GEMINI_SUMMARIZER_THINKING_LEVEL: "low"
      }
    }
  ]
};

