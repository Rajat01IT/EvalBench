# Architecture

React + Vite communicates with a versioned FastAPI API. SQLAlchemy persists providers, datasets, runs, results, evaluations, and pricing in PostgreSQL. Celery and Redis are included for background execution; the API also supports bounded in-process task execution for local development. Provider adapters isolate OpenAI, Gemini, Anthropic, Groq, and OpenAI-compatible APIs behind one interface.
