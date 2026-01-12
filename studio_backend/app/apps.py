from django.apps import AppConfig


class AppConfig(AppConfig):
    name = 'app'
    default_auto_field = 'django.db.models.BigAutoField'

    def ready(self):
        # Importa os signals para que sejam registrados
        import app.signals  # noqa: F401
