from django.contrib import admin
from .models import (
    Usuario,
    Estudio,
    DiaDisponivel,
    HorarioDisponivel,
    AtribuicaoInstrutora,
    Matricula,
)

# =============================
# USUÁRIO CUSTOMIZADO
# =============================
@admin.register(Usuario)
class UsuarioAdmin(admin.ModelAdmin):
    list_display = ("email", "tipo", "cpf_cnpj")
    list_filter = ("tipo",)
    search_fields = ("email", "cpf_cnpj")
    ordering = ("email",)
    fieldsets = (
        ("Informações de Login", {
            "fields": ("email", "password")
        }),
        ("Informações Pessoais", {
            "fields": ("first_name", "last_name", "cpf_cnpj")
        }),
        ("Classificação", {
            "fields": ("tipo",)
        }),
        ("Permissões", {
            "fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")
        }),
    )


# =============================
# ESTÚDIO
# =============================
class DiaDisponivelInline(admin.TabularInline):
    model = DiaDisponivel
    extra = 1


@admin.register(Estudio)
class EstudioAdmin(admin.ModelAdmin):
    list_display = ("nome", "owner", "criado_em")
    search_fields = ("nome", "owner__email")
    list_filter = ("criado_em",)
    inlines = [DiaDisponivelInline]


# =============================
# DIAS DISPONÍVEIS
# =============================
class HorarioDisponivelInline(admin.TabularInline):
    model = HorarioDisponivel
    extra = 1


@admin.register(DiaDisponivel)
class DiaDisponivelAdmin(admin.ModelAdmin):
    list_display = ("estudio", "dia_semana", "ativo")
    list_filter = ("dia_semana", "ativo", "estudio")
    search_fields = ("estudio__nome",)
    inlines = [HorarioDisponivelInline]


# =============================
# HORÁRIOS DISPONÍVEIS
# =============================
@admin.register(HorarioDisponivel)
class HorarioDisponivelAdmin(admin.ModelAdmin):
    list_display = ("dia", "inicio", "fim", "duracao_minutos", "capacidade_por_instrutora")
    list_filter = ("dia__estudio", "dia__dia_semana")
    search_fields = ("dia__estudio__nome",)


# =============================
# ATRIBUIÇÃO DE INSTRUTORA
# =============================
class MatriculaInline(admin.TabularInline):
    model = Matricula
    extra = 1
    

    def has_add_permission(self, request, obj):
        return obj is not None  # só permite adicionar quando já existe no banco


@admin.register(AtribuicaoInstrutora)
class AtribuicaoInstrutoraAdmin(admin.ModelAdmin):
    list_display = ("instrutora", "horario", "criada_em")
    list_filter = ("instrutora", "horario__dia__estudio")
    search_fields = ("instrutora__email", "horario__dia__estudio__nome")
    inlines = [MatriculaInline]


# =============================
# MATRÍCULA
# =============================
@admin.register(Matricula)
class MatriculaAdmin(admin.ModelAdmin):
    list_display = ("aluno", "atribuicao", "criada_em")
    list_filter = ("atribuicao__instrutora", "atribuicao__horario__dia__estudio")
    search_fields = ("aluno__email", "atribuicao__instrutora__email")
