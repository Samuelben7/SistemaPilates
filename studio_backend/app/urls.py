# app/urls.py
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    EstudioViewSet, InstrutoraViewSet, AlunoViewSet,
    DiaDisponivelViewSet, HorarioDisponivelViewSet,
    AtribuicaoInstrutoraViewSet, MatriculaViewSet,
    RegisterView, LogoutView, ActivateView, LoginView ,PlanoViewSet,
    ContratoInstrutoraViewSet,
    MatriculaPlanoViewSet,
    AulaMinistradaViewSet,
    PagamentoInstrutoraViewSet
)
from rest_framework_simplejwt.views import TokenRefreshView  # ← Removi TokenObtainPairView

router = DefaultRouter()
router.register("estudios", EstudioViewSet, basename="estudios")
router.register("instrutoras", InstrutoraViewSet, basename="instrutoras")
router.register("alunos", AlunoViewSet, basename="alunos")
router.register("dias", DiaDisponivelViewSet, basename="dias")
router.register("horarios", HorarioDisponivelViewSet, basename="horarios")
router.register("atribuicoes", AtribuicaoInstrutoraViewSet, basename="atribuicoes")
router.register("matriculas", MatriculaViewSet, basename="matriculas")
router.register(r'dias_disponiveis', DiaDisponivelViewSet, basename='dia-disponivel')
router.register(r'horarios_disponiveis', HorarioDisponivelViewSet, basename='horario-disponivel')
router.register(r'atribuicoes_instrutoras', AtribuicaoInstrutoraViewSet, basename='atribuicao-instrutora')
router.register(r'planos', PlanoViewSet, basename='plano')
router.register(r'contratos_instrutoras', ContratoInstrutoraViewSet, basename='contrato-instrutora')
router.register(r'matriculas_plano', MatriculaPlanoViewSet, basename='matricula-plano')
router.register(r'aulas_ministradas', AulaMinistradaViewSet, basename='aula-ministrada')
router.register(r'pagamentos_instrutoras', PagamentoInstrutoraViewSet, basename='pagamento-instrutora')


urlpatterns = [
    path("", include(router.urls)),
    
    path("register/", RegisterView.as_view(), name="register"),
    path("login/", LoginView.as_view(), name="login"),  # ✅ AGORA SIM!
    path("refresh/", TokenRefreshView.as_view(), name="refresh"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("confirm-email/<uid>/<token>/", ActivateView.as_view(), name="confirm-email"),
]