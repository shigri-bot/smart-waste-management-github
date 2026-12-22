import os

# Read ai-service/.env if python-dotenv is installed (works the same on Windows, macOS and Linux; no "export" needed).
try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except ImportError:
    pass

from app import create_app  # noqa: E402  (must come after the .env is loaded)

app = create_app()
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 8000)))
