# app/urls.py
from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    EstudioViewSet, InstrutoraViewSet, AlunoViewSet,
    DiaDisponivelViewSet, HorarioDisponivelViewSet,
    AtribuicaoInstrutoraViewSet, MatriculaViewSet,
    RegisterView, LogoutView, ActivateView, LoginView, PlanoViewSet,
    ContratoInstrutoraViewSet,
    MatriculaPlanoViewSet,
    AulaMinistradaViewSet,
    PagamentoInstrutoraViewSet,
    DashboardFinanceiroView,
    ResumoInstrutora,
    RelatorioMensalInstrutora,
    AniversariosView,
    EstatisticasAtendimentosView
)
from rest_framework_simplejwt.views import TokenRefreshView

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
    path("login/", LoginView.as_view(), name="login"),
    path("refresh/", TokenRefreshView.as_view(), name="refresh"),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("confirm-email/<uid>/<token>/", ActivateView.as_view(), name="confirm-email"),

    # Dashboard Financeiro
    path("financeiro/dashboard/", DashboardFinanceiroView.as_view(), name="financeiro-dashboard"),
    path("financeiro/instrutora/<int:instrutora_id>/", ResumoInstrutora.as_view(), name="financeiro-instrutora"),
    path("financeiro/meu-resumo/", ResumoInstrutora.as_view(), name="financeiro-meu-resumo"),

    # Relatório Mensal por Instrutora
    path("financeiro/relatorio-mensal/<int:instrutora_id>/", RelatorioMensalInstrutora.as_view(), name="relatorio-mensal-instrutora"),
    path("financeiro/meu-relatorio/", RelatorioMensalInstrutora.as_view(), name="meu-relatorio-mensal"),

    # Aniversariantes e Aniversários de Matrícula
    path("aniversarios/", AniversariosView.as_view(), name="aniversarios"),

    # Estatísticas de Atendimentos (Home)
    path("estatisticas-atendimentos/", EstatisticasAtendimentosView.as_view(), name="estatisticas-atendimentos"),
]