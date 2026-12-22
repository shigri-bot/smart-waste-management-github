from flask import Flask, jsonify


def create_app():
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 64 * 1024 * 1024  # training payloads can be large
    from .routes.api import bp
    app.register_blueprint(bp)

    @app.errorhandler(Exception)
    def handle(e):  # never leak stack traces
        code = getattr(e, "code", 500) if isinstance(getattr(e, "code", None), int) else 500
        app.logger.exception("error")
        return jsonify(error=str(e) if code < 500 else "internal error"), code
    return app
