from rest_framework import serializers
from .models import (
    Usuario, Estudio, EstudioInstrutora,
    DiaDisponivel, HorarioDisponivel,
    AtribuicaoInstrutora, Matricula, Plano,
    ContratoInstrutora,
    MatriculaPlano,
    AulaMinistrada,
    PagamentoInstrutora
)
from django.contrib.auth import get_user_model, authenticate
from django.db.models import Count, Q

Usuario = get_user_model()


# ==========================================
# SERIALIZERS BÁSICOS (ALUNOS)
# ==========================================
class AlunoSimplificadoSerializer(serializers.ModelSerializer):
    """Serializer simplificado para listar alunos dentro de horários"""
    foto_perfil_url = serializers.SerializerMethodField()
    
    class Meta:
        model = Usuario
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "foto_perfil_url",
        ]
    
    def get_foto_perfil_url(self, obj):
        request = self.context.get("request")
        if obj.foto_perfil and request:
            return request.build_absolute_uri(obj.foto_perfil.url)
        return None


# ==========================================
# SERIALIZERS DE HORÁRIOS COM DETALHES
# ==========================================
class HorarioComAlunosSerializer(serializers.ModelSerializer):
    """Horário com informações de capacidade e alunos matriculados"""
    dia_nome = serializers.SerializerMethodField()
    horario_str = serializers.SerializerMethodField()
    vagas_totais = serializers.IntegerField(source='capacidade_por_instrutora', read_only=True)
    vagas_ocupadas = serializers.SerializerMethodField()
    vagas_disponiveis = serializers.SerializerMethodField()
    alunos_matriculados = serializers.SerializerMethodField()
    atribuicao_id = serializers.SerializerMethodField()
    
    class Meta:
        model = HorarioDisponivel
        fields = [
            'id',
            'dia_nome',
            'inicio',
            'fim',
            'horario_str',
            'duracao_minutos',
            'vagas_totais',
            'vagas_ocupadas',
            'vagas_disponiveis',
            'alunos_matriculados',
            'atribuicao_id',
        ]
    
    def get_dia_nome(self, obj):
        return obj.dia.get_dia_semana_display()
    
    def get_horario_str(self, obj):
        return f"{obj.inicio.strftime('%H:%M')} às {obj.fim.strftime('%H:%M')}"
    
    def get_atribuicao_id(self, obj):
        """Retorna o ID da atribuição desta instrutora neste horário"""
        instrutora_id = self.context.get('instrutora_id')
        if instrutora_id:
            atribuicao = obj.atribuicoes.filter(instrutora_id=instrutora_id).first()
            return atribuicao.id if atribuicao else None
        return None
    
    def get_vagas_ocupadas(self, obj):
        """Conta quantos alunos estão matriculados neste horário com esta instrutora"""
        instrutora_id = self.context.get('instrutora_id')
        if instrutora_id:
            atribuicao = obj.atribuicoes.filter(instrutora_id=instrutora_id).first()
            if atribuicao:
                return atribuicao.matriculas.count()
        return 0
    
    def get_vagas_disponiveis(self, obj):
        vagas_ocupadas = self.get_vagas_ocupadas(obj)
        return obj.capacidade_por_instrutora - vagas_ocupadas
    
    def get_alunos_matriculados(self, obj):
        """Lista os alunos matriculados neste horário com esta instrutora"""
        instrutora_id = self.context.get('instrutora_id')
        if instrutora_id:
            atribuicao = obj.atribuicoes.filter(instrutora_id=instrutora_id).first()
            if atribuicao:
                alunos = Usuario.objects.filter(
                    matriculas__atribuicao=atribuicao
                ).distinct()
                return AlunoSimplificadoSerializer(
                    alunos, 
                    many=True, 
                    context=self.context
                ).data
        return []


# ==========================================
# SERIALIZERS DE DIAS COM HORÁRIOS
# ==========================================
class DiaComHorariosSerializer(serializers.ModelSerializer):
    """Dia da semana com todos os horários e suas informações"""
    dia_nome = serializers.SerializerMethodField()
    horarios = serializers.SerializerMethodField()
    total_horarios = serializers.SerializerMethodField()
    
    class Meta:
        model = DiaDisponivel
        fields = [
            'id',
            'dia_semana',
            'dia_nome',
            'ativo',
            'total_horarios',
            'horarios',
        ]
    
    def get_dia_nome(self, obj):
        return obj.get_dia_semana_display()
    
    def get_total_horarios(self, obj):
        """Conta quantos horários tem neste dia"""
        instrutora_id = self.context.get('instrutora_id')
        if instrutora_id:
            return obj.horarios.filter(atribuicoes__instrutora_id=instrutora_id).count()
        return obj.horarios.count()
    
    def get_horarios(self, obj):
        """Lista todos os horários deste dia para esta instrutora"""
        instrutora_id = self.context.get('instrutora_id')
        if instrutora_id:
            # Filtra apenas horários onde a instrutora está atribuída
            horarios = obj.horarios.filter(
                atribuicoes__instrutora_id=instrutora_id
            ).distinct().order_by('inicio')
        else:
            horarios = obj.horarios.all().order_by('inicio')
        
        return HorarioComAlunosSerializer(
            horarios,
            many=True,
            context=self.context
        ).data


# ==========================================
# SERIALIZER COMPLETO DA INSTRUTORA
# ==========================================
class InstrutoraDetalhadaSerializer(serializers.ModelSerializer):
    """Serializer completo com agenda, horários, alunos e vagas"""
    foto_perfil_url = serializers.SerializerMethodField()
    estudio = serializers.SerializerMethodField()
    estudio_logo_url = serializers.SerializerMethodField()
    
    # Agenda completa da instrutora
    agenda = serializers.SerializerMethodField()
    
    # Estatísticas gerais
    total_horarios = serializers.SerializerMethodField()
    total_alunos = serializers.SerializerMethodField()
    total_vagas = serializers.SerializerMethodField()
    total_vagas_ocupadas = serializers.SerializerMethodField()
    total_vagas_disponiveis = serializers.SerializerMethodField()
    
    class Meta:
        model = Usuario
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "cpf_cnpj",
            "tipo",
            "data_nascimento",
            "cep",
            "estado",
            "bairro",
            "numero",
            "complemento",
            "foto_perfil_url",
            "estudio",
            "estudio_logo_url",
            # Dados da agenda
            "agenda",
            "total_horarios",
            "total_alunos",
            "total_vagas",
            "total_vagas_ocupadas",
            "total_vagas_disponiveis",
        ]
    
    def get_foto_perfil_url(self, obj):
        request = self.context.get("request")
        if obj.foto_perfil and request:
            return request.build_absolute_uri(obj.foto_perfil.url)
        return None
    
    def get_estudio(self, obj):
        relacao = obj.estudios.select_related("estudio").first()
        if relacao:
            return {
                "id": relacao.estudio.id,
                "nome": relacao.estudio.nome,
                "endereco": relacao.estudio.endereco,
            }
        return None
    
    def get_estudio_logo_url(self, obj):
        request = self.context.get("request")
        if not request:
            return None
        
        relacao = obj.estudios.select_related("estudio").first()
        if relacao and relacao.estudio.logo:
            return request.build_absolute_uri(relacao.estudio.logo.url)
        return None
    
    def get_agenda(self, obj):
        """Retorna a agenda completa organizada por dia da semana"""
        # Pega o estúdio da instrutora
        relacao = obj.estudios.select_related("estudio").first()
        if not relacao:
            return []
        
        estudio = relacao.estudio
        
        # Pega todos os dias disponíveis do estúdio
        dias = DiaDisponivel.objects.filter(
            estudio=estudio,
            horarios__atribuicoes__instrutora=obj
        ).distinct().order_by('dia_semana')
        
        # Adiciona o ID da instrutora ao contexto para os serializers aninhados
        context = self.context.copy()
        context['instrutora_id'] = obj.id
        
        return DiaComHorariosSerializer(
            dias,
            many=True,
            context=context
        ).data
    
    def get_total_horarios(self, obj):
        """Total de horários atribuídos"""
        return obj.atribuicoes.count()
    
    def get_total_alunos(self, obj):
        """Total de alunos únicos matriculados com esta instrutora"""
        return Usuario.objects.filter(
            matriculas__atribuicao__instrutora=obj
        ).distinct().count()
    
    def get_total_vagas(self, obj):
        """Total de vagas disponíveis (soma de capacidade de todos horários)"""
        atribuicoes = obj.atribuicoes.select_related('horario')
        return sum(a.horario.capacidade_por_instrutora for a in atribuicoes)
    
    def get_total_vagas_ocupadas(self, obj):
        """Total de vagas ocupadas"""
        return Matricula.objects.filter(
            atribuicao__instrutora=obj
        ).count()
    
    def get_total_vagas_disponiveis(self, obj):
        """Total de vagas ainda disponíveis"""
        return self.get_total_vagas(obj) - self.get_total_vagas_ocupadas(obj)


# ==========================================
# SERIALIZER SIMPLIFICADO DA INSTRUTORA (PARA LISTAGEM)
# ==========================================
class InstrutoraListagemSerializer(serializers.ModelSerializer):
    """Versão simplificada para listagem rápida"""
    foto_perfil_url = serializers.SerializerMethodField()
    estudio_nome = serializers.SerializerMethodField()
    total_horarios = serializers.SerializerMethodField()
    total_alunos = serializers.SerializerMethodField()
    
    class Meta:
        model = Usuario
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "foto_perfil_url",
            "estudio_nome",
            "total_horarios",
            "total_alunos",
        ]
    
    def get_foto_perfil_url(self, obj):
        request = self.context.get("request")
        if obj.foto_perfil and request:
            return request.build_absolute_uri(obj.foto_perfil.url)
        return None
    
    def get_estudio_nome(self, obj):
        relacao = obj.estudios.select_related("estudio").first()
        return relacao.estudio.nome if relacao else None
    
    def get_total_horarios(self, obj):
        return obj.atribuicoes.count()
    
    def get_total_alunos(self, obj):
        return Usuario.objects.filter(
            matriculas__atribuicao__instrutora=obj
        ).distinct().count()


# ==========================================
# SERIALIZERS ORIGINAIS (mantidos para compatibilidade)
# ==========================================
class UsuarioSerializer(serializers.ModelSerializer):
    foto_perfil_url = serializers.SerializerMethodField()
    estudio = serializers.SerializerMethodField()
    estudio_logo_url = serializers.SerializerMethodField()

    class Meta:
        model = Usuario
        fields = [
            "id",
            "email",
            "first_name",
            "last_name",
            "cpf_cnpj",
            "tipo",
            "data_nascimento",
            "cep",
            "estado",
            "bairro",
            "numero",
            "complemento",
            "estudio",
            "foto_perfil",
            "foto_perfil_url",
            "estudio_logo_url",
            "password",
        ]
        extra_kwargs = {
            "password": {"write_only": True},
            "foto_perfil": {"required": False},
        }

    def get_foto_perfil_url(self, obj):
        request = self.context.get("request")
        if obj.foto_perfil and request:
            return request.build_absolute_uri(obj.foto_perfil.url)
        return None

    def get_estudio(self, obj):
        if obj.tipo == "aluno":
            return obj.estudio.id if obj.estudio else None
        if obj.tipo == "instrutora":
            relacao = obj.estudios.select_related("estudio").first()
            return relacao.estudio.id if relacao else None
        return None

    def get_estudio_logo_url(self, obj):
        request = self.context.get("request")
        if not request:
            return None
        if obj.tipo == "aluno" and obj.estudio and obj.estudio.logo:
            return request.build_absolute_uri(obj.estudio.logo.url)
        if obj.tipo == "instrutora":
            relacao = obj.estudios.select_related("estudio").first()
            if relacao and relacao.estudio.logo:
                return request.build_absolute_uri(relacao.estudio.logo.url)
        return None

    def create(self, validated_data):
        password = validated_data.pop("password", None)
        user = Usuario(**validated_data)
        if password:
            user.set_password(password)
        user.save()
        return user


class EstudioSerializer(serializers.ModelSerializer):
    owner_email = serializers.ReadOnlyField(source="owner.email")
    logo_url = serializers.SerializerMethodField()

    class Meta:
        model = Estudio
        fields = [
            "id",
            "nome",
            "endereco",
            "cnpj",
            "owner",
            "owner_email",
            "logo",
            "logo_url",
            "criado_em",
        ]
        extra_kwargs = {
            "logo": {"required": False},
        }

    def get_logo_url(self, obj):
        request = self.context.get("request")
        if obj.logo and request:
            return request.build_absolute_uri(obj.logo.url)
        return None


class EstudioInstrutoraSerializer(serializers.ModelSerializer):
    instrutora_email = serializers.ReadOnlyField(source="instrutora.email")

    class Meta:
        model = EstudioInstrutora
        fields = "__all__"


class DiaDisponivelSerializer(serializers.ModelSerializer):
    estudio = serializers.PrimaryKeyRelatedField(read_only=True)
    dia_nome = serializers.SerializerMethodField()

    class Meta:
        model = DiaDisponivel
        fields = ['id', 'dia_semana', 'dia_nome', 'ativo', 'estudio']
    
    def get_dia_nome(self, obj):
        return obj.get_dia_semana_display()


class HorarioDisponivelSerializer(serializers.ModelSerializer):
    dia = serializers.PrimaryKeyRelatedField(queryset=DiaDisponivel.objects.all())
    dia_nome = serializers.SerializerMethodField()
    horario_str = serializers.SerializerMethodField()

    class Meta:
        model = HorarioDisponivel
        fields = ['id', 'dia', 'dia_nome', 'inicio', 'fim', 'horario_str', 'duracao_minutos', 'capacidade_por_instrutora']

    def get_dia_nome(self, obj):
        return obj.dia.get_dia_semana_display()

    def get_horario_str(self, obj):
        return f"{obj.inicio.strftime('%H:%M')} às {obj.fim.strftime('%H:%M')}"


class AtribuicaoInstrutoraSerializer(serializers.ModelSerializer):
    instrutora_email = serializers.ReadOnlyField(source="instrutora.email")
    instrutora_nome = serializers.SerializerMethodField()
    dia_nome = serializers.SerializerMethodField()
    horario_str = serializers.SerializerMethodField()
    capacidade = serializers.SerializerMethodField()
    total_matriculas = serializers.SerializerMethodField()
    vagas_disponiveis = serializers.SerializerMethodField()

    class Meta:
        model = AtribuicaoInstrutora
        fields = [
            'id',
            'instrutora',
            'instrutora_email',
            'instrutora_nome',
            'horario',
            'dia_nome',
            'horario_str',
            'capacidade',
            'total_matriculas',
            'vagas_disponiveis',
            'criada_em',
        ]

    def get_instrutora_nome(self, obj):
        return f"{obj.instrutora.first_name} {obj.instrutora.last_name}".strip() or obj.instrutora.email

    def get_dia_nome(self, obj):
        return obj.horario.dia.get_dia_semana_display()

    def get_horario_str(self, obj):
        return f"{obj.horario.inicio.strftime('%H:%M')} às {obj.horario.fim.strftime('%H:%M')}"

    def get_capacidade(self, obj):
        return obj.horario.capacidade_por_instrutora

    def get_total_matriculas(self, obj):
        return obj.matriculas.count()

    def get_vagas_disponiveis(self, obj):
        capacidade = obj.horario.capacidade_por_instrutora
        total_matriculas = obj.matriculas.count()
        return capacidade - total_matriculas


class MatriculaSerializer(serializers.ModelSerializer):
    aluno_email = serializers.ReadOnlyField(source="aluno.email")
    aluno_nome = serializers.SerializerMethodField()
    aluno_foto = serializers.SerializerMethodField()
    estudio_logo = serializers.SerializerMethodField()

    # Dados da atribuição
    instrutora_id = serializers.ReadOnlyField(source="atribuicao.instrutora.id")
    instrutora_nome = serializers.SerializerMethodField()
    dia_nome = serializers.SerializerMethodField()
    horario_str = serializers.SerializerMethodField()

    class Meta:
        model = Matricula
        fields = [
            'id',
            'aluno',
            'aluno_nome',
            'aluno_email',
            'aluno_foto',
            'atribuicao',
            'instrutora_id',
            'instrutora_nome',
            'dia_nome',
            'horario_str',
            'estudio_logo',
            'criada_em',
        ]

    def get_aluno_nome(self, obj):
        return f"{obj.aluno.first_name} {obj.aluno.last_name}".strip() or obj.aluno.email

    def get_aluno_foto(self, obj):
        request = self.context.get("request")
        if obj.aluno.foto_perfil and request:
            return request.build_absolute_uri(obj.aluno.foto_perfil.url)
        return None

    def get_estudio_logo(self, obj):
        request = self.context.get("request")
        estudio = obj.aluno.estudio
        if estudio and estudio.logo and request:
            return request.build_absolute_uri(estudio.logo.url)
        return None

    def get_instrutora_nome(self, obj):
        instrutora = obj.atribuicao.instrutora
        return f"{instrutora.first_name} {instrutora.last_name}".strip() or instrutora.email

    def get_dia_nome(self, obj):
        return obj.atribuicao.horario.dia.get_dia_semana_display()

    def get_horario_str(self, obj):
        horario = obj.atribuicao.horario
        return f"{horario.inicio.strftime('%H:%M')} às {horario.fim.strftime('%H:%M')}"


class RegisterSerializer(serializers.ModelSerializer):
    class Meta:
        model = Usuario
        fields = ["email", "password", "cpf_cnpj", "tipo", "estudio"]
        extra_kwargs = {"password": {"write_only": True}}

    def create(self, validated_data):
        password = validated_data.pop("password")
        user = Usuario.objects.create_user(
            email=validated_data.get("email"),
            password=password,
            cpf_cnpj=validated_data.get("cpf_cnpj"),
            tipo=validated_data.get("tipo"),
            estudio=validated_data.get("estudio"),
            is_active=False
        )
        return user


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        email = attrs.get("email")
        password = attrs.get("password")

        if email and password:
            user = authenticate(request=self.context.get('request'), username=email, password=password)
            if not user:
                raise serializers.ValidationError("Credenciais inválidas.")
            if not user.is_active:
                raise serializers.ValidationError("Conta ainda não ativada. Verifique seu e-mail.")
            attrs["user"] = user
            return attrs
        raise serializers.ValidationError("Informe email e senha.")





# ==========================================
# PLANO SERIALIZER
# ==========================================

class PlanoSerializer(serializers.ModelSerializer):
    estudio_nome = serializers.ReadOnlyField(source='estudio.nome')
    tipo_display = serializers.CharField(source='get_tipo_display', read_only=True)
    periodicidade_display = serializers.CharField(source='get_periodicidade_display', read_only=True)
    total_aulas_periodo = serializers.SerializerMethodField()
    
    class Meta:
        model = Plano
        fields = [
            'id',
            'estudio',
            'estudio_nome',
            'nome',
            'tipo',
            'tipo_display',
            'periodicidade',
            'periodicidade_display',
            'vezes_por_semana',
            'quantidade_aulas',
            'valor_total',
            'valor_por_aula',
            'duracao_aula_minutos',
            'total_aulas_periodo',
            'ativo',
            'criado_em',
            'atualizado_em',
        ]
        read_only_fields = ['estudio', 'valor_por_aula', 'criado_em', 'atualizado_em']
    
    def get_total_aulas_periodo(self, obj):
        return obj.calcular_total_aulas_periodo()
    
    def validate(self, data):
        # Validações customizadas
        tipo = data.get('tipo')
        
        if tipo == 'fixo':
            if not data.get('vezes_por_semana'):
                raise serializers.ValidationError({
                    'vezes_por_semana': 'Planos fixos precisam informar vezes por semana'
                })
            if data.get('periodicidade') == 'diario':
                raise serializers.ValidationError({
                    'periodicidade': 'Planos fixos não podem ter periodicidade diária'
                })
        
        elif tipo == 'rotativo':
            if not data.get('quantidade_aulas'):
                raise serializers.ValidationError({
                    'quantidade_aulas': 'Planos rotativos precisam informar quantidade de aulas'
                })
        
        return data


class PlanoListagemSerializer(serializers.ModelSerializer):
    """Versão simplificada para listagem"""
    tipo_display = serializers.CharField(source='get_tipo_display', read_only=True)
    periodicidade_display = serializers.CharField(source='get_periodicidade_display', read_only=True)
    total_matriculas = serializers.SerializerMethodField()
    
    class Meta:
        model = Plano
        fields = [
            'id',
            'nome',
            'tipo',
            'tipo_display',
            'periodicidade',
            'periodicidade_display',
            'vezes_por_semana',
            'quantidade_aulas',
            'valor_total',
            'valor_por_aula',
            'ativo',
            'total_matriculas',
        ]
    
    def get_total_matriculas(self, obj):
        return obj.matriculas.filter(status='ativo').count()


# ==========================================
# CONTRATO INSTRUTORA SERIALIZER
# ==========================================

class ContratoInstrutoraSerializer(serializers.ModelSerializer):
    instrutora_nome = serializers.SerializerMethodField()
    instrutora_email = serializers.ReadOnlyField(source='instrutora.email')
    estudio_nome = serializers.ReadOnlyField(source='estudio.nome')
    vigente = serializers.SerializerMethodField()
    
    class Meta:
        model = ContratoInstrutora
        fields = [
            'id',
            'estudio',
            'estudio_nome',
            'instrutora',
            'instrutora_nome',
            'instrutora_email',
            'percentual_pagamento',
            'data_inicio',
            'data_fim',
            'ativo',
            'vigente',
            'observacoes',
            'criado_em',
            'atualizado_em',
        ]
        read_only_fields = ['estudio', 'criado_em', 'atualizado_em']
    
    def get_instrutora_nome(self, obj):
        return f"{obj.instrutora.first_name} {obj.instrutora.last_name}".strip() or obj.instrutora.email
    
    def get_vigente(self, obj):
        """Verifica se o contrato está vigente"""
        from django.utils import timezone
        hoje = timezone.now().date()
        
        if not obj.ativo:
            return False
        
        if obj.data_inicio > hoje:
            return False
        
        if obj.data_fim and obj.data_fim < hoje:
            return False
        
        return True
    
    def validate(self, data):
        if data.get('percentual_pagamento'):
            if data['percentual_pagamento'] < 0 or data['percentual_pagamento'] > 100:
                raise serializers.ValidationError({
                    'percentual_pagamento': 'O percentual deve estar entre 0 e 100'
                })
        
        data_inicio = data.get('data_inicio')
        data_fim = data.get('data_fim')
        
        if data_fim and data_inicio and data_fim < data_inicio:
            raise serializers.ValidationError({
                'data_fim': 'Data de fim não pode ser anterior à data de início'
            })
        
        return data


# ==========================================
# MATRÍCULA PLANO SERIALIZER
# ==========================================

class MatriculaPlanoSerializer(serializers.ModelSerializer):
    aluno_nome = serializers.SerializerMethodField()
    aluno_email = serializers.ReadOnlyField(source='aluno.email')
    aluno_foto = serializers.SerializerMethodField()

    plano_nome = serializers.ReadOnlyField(source='plano.nome')
    plano_valor = serializers.ReadOnlyField(source='plano.valor_total')
    plano_tipo = serializers.ReadOnlyField(source='plano.tipo')

    status_display = serializers.CharField(source='get_status_display', read_only=True)
    vigente = serializers.SerializerMethodField()
    total_aulas_realizadas = serializers.SerializerMethodField()

    # Horários vinculados ao aluno
    horarios_vinculados = serializers.SerializerMethodField()

    class Meta:
        model = MatriculaPlano
        fields = [
            'id',
            'aluno',
            'aluno_nome',
            'aluno_email',
            'aluno_foto',
            'plano',
            'plano_nome',
            'plano_valor',
            'plano_tipo',
            'data_inicio',
            'data_fim',
            'valor_pago',
            'status',
            'status_display',
            'vigente',
            'aulas_restantes',
            'total_aulas_realizadas',
            'horarios_vinculados',
            'observacoes',
            'criado_em',
            'atualizado_em',
        ]
        read_only_fields = ['data_fim', 'criado_em', 'atualizado_em']

    def get_aluno_nome(self, obj):
        return f"{obj.aluno.first_name} {obj.aluno.last_name}".strip() or obj.aluno.email

    def get_aluno_foto(self, obj):
        request = self.context.get('request')
        if obj.aluno.foto_perfil and request:
            return request.build_absolute_uri(obj.aluno.foto_perfil.url)
        return None

    def get_vigente(self, obj):
        return obj.esta_vigente()

    def get_total_aulas_realizadas(self, obj):
        return obj.aulas_ministradas.filter(presente=True).count()

    def get_horarios_vinculados(self, obj):
        """Retorna os horários vinculados ao aluno desta matrícula"""
        # Buscar todas as matrículas de horário do aluno
        matriculas_horario = Matricula.objects.filter(
            aluno=obj.aluno
        ).select_related(
            'atribuicao__instrutora',
            'atribuicao__horario__dia'
        )

        horarios = []
        for m in matriculas_horario:
            atrib = m.atribuicao
            instrutora = atrib.instrutora
            horario = atrib.horario

            horarios.append({
                'id': m.id,
                'atribuicao_id': atrib.id,
                'instrutora_id': instrutora.id,
                'instrutora_nome': f"{instrutora.first_name} {instrutora.last_name}".strip() or instrutora.email,
                'dia_nome': horario.dia.get_dia_semana_display(),
                'horario_str': f"{horario.inicio.strftime('%H:%M')} às {horario.fim.strftime('%H:%M')}",
            })

        return horarios


class MatriculaPlanoListagemSerializer(serializers.ModelSerializer):
    """Versão simplificada para listagem"""
    aluno_nome = serializers.SerializerMethodField()
    aluno_email = serializers.ReadOnlyField(source='aluno.email')
    aluno_foto = serializers.SerializerMethodField()
    aluno = serializers.ReadOnlyField(source='aluno.id')

    plano_nome = serializers.ReadOnlyField(source='plano.nome')
    plano_valor = serializers.ReadOnlyField(source='plano.valor_total')
    plano_tipo = serializers.ReadOnlyField(source='plano.tipo')

    status_display = serializers.CharField(source='get_status_display', read_only=True)
    vigente = serializers.SerializerMethodField()
    total_aulas_realizadas = serializers.SerializerMethodField()

    # Horários vinculados ao aluno
    horarios_vinculados = serializers.SerializerMethodField()

    class Meta:
        model = MatriculaPlano
        fields = [
            'id',
            'aluno',
            'aluno_nome',
            'aluno_email',
            'aluno_foto',
            'plano',
            'plano_nome',
            'plano_valor',
            'plano_tipo',
            'data_inicio',
            'data_fim',
            'valor_pago',
            'status',
            'status_display',
            'vigente',
            'aulas_restantes',
            'total_aulas_realizadas',
            'horarios_vinculados',
            'observacoes',
        ]

    def get_aluno_nome(self, obj):
        return f"{obj.aluno.first_name} {obj.aluno.last_name}".strip() or obj.aluno.email

    def get_aluno_foto(self, obj):
        request = self.context.get('request')
        if obj.aluno.foto_perfil and request:
            return request.build_absolute_uri(obj.aluno.foto_perfil.url)
        return None

    def get_vigente(self, obj):
        return obj.esta_vigente()

    def get_total_aulas_realizadas(self, obj):
        return obj.aulas_ministradas.filter(presente=True).count()

    def get_horarios_vinculados(self, obj):
        """Retorna os horários vinculados ao aluno desta matrícula"""
        # Buscar todas as matrículas de horário do aluno
        matriculas_horario = Matricula.objects.filter(
            aluno=obj.aluno
        ).select_related(
            'atribuicao__instrutora',
            'atribuicao__horario__dia'
        )

        horarios = []
        for m in matriculas_horario:
            atrib = m.atribuicao
            instrutora = atrib.instrutora
            horario = atrib.horario

            horarios.append({
                'id': m.id,
                'atribuicao_id': atrib.id,
                'instrutora_id': instrutora.id,
                'instrutora_nome': f"{instrutora.first_name} {instrutora.last_name}".strip() or instrutora.email,
                'dia_nome': horario.dia.get_dia_semana_display(),
                'horario_str': f"{horario.inicio.strftime('%H:%M')} às {horario.fim.strftime('%H:%M')}",
            })

        return horarios


# ==========================================
# AULA MINISTRADA SERIALIZER
# ==========================================

class AulaMinistradaSerializer(serializers.ModelSerializer):
    aluno_nome = serializers.SerializerMethodField()
    aluno_email = serializers.ReadOnlyField(source='matricula_plano.aluno.email')

    instrutora_nome = serializers.SerializerMethodField()
    instrutora_email = serializers.ReadOnlyField(source='instrutora.email')

    plano_nome = serializers.ReadOnlyField(source='matricula_plano.plano.nome')

    # Novos campos de status
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    sigla_status = serializers.SerializerMethodField()

    class Meta:
        model = AulaMinistrada
        fields = [
            'id',
            'matricula_plano',
            'aluno_nome',
            'aluno_email',
            'instrutora',
            'instrutora_nome',
            'instrutora_email',
            'atribuicao',
            'plano_nome',
            'data_aula',
            'horario_inicio',
            'horario_fim',
            'status',
            'status_display',
            'sigla_status',
            'presente',
            'aula_dada',
            'permite_reposicao',
            'valor_aula',
            'valor_base_aula_plano',
            'valor_instrutora',
            'percentual_aplicado',
            'observacoes',
            'criado_em',
        ]
        read_only_fields = [
            'presente',
            'aula_dada',
            'permite_reposicao',
            'valor_aula',
            'valor_base_aula_plano',
            'valor_instrutora',
            'percentual_aplicado',
            'criado_em'
        ]

    def get_aluno_nome(self, obj):
        aluno = obj.matricula_plano.aluno
        return f"{aluno.first_name} {aluno.last_name}".strip() or aluno.email

    def get_instrutora_nome(self, obj):
        return f"{obj.instrutora.first_name} {obj.instrutora.last_name}".strip() or obj.instrutora.email

    def get_sigla_status(self, obj):
        return obj.get_sigla_status()


class AulaMinistradaListagemSerializer(serializers.ModelSerializer):
    """Versão simplificada para listagem"""
    aluno_nome = serializers.SerializerMethodField()
    instrutora_nome = serializers.SerializerMethodField()
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    sigla_status = serializers.SerializerMethodField()

    class Meta:
        model = AulaMinistrada
        fields = [
            'id',
            'aluno_nome',
            'instrutora_nome',
            'data_aula',
            'horario_inicio',
            'horario_fim',
            'status',
            'status_display',
            'sigla_status',
            'presente',
            'aula_dada',
            'permite_reposicao',
            'valor_instrutora',
        ]

    def get_aluno_nome(self, obj):
        aluno = obj.matricula_plano.aluno
        return f"{aluno.first_name} {aluno.last_name}".strip() or aluno.email

    def get_instrutora_nome(self, obj):
        return f"{obj.instrutora.first_name} {obj.instrutora.last_name}".strip() or obj.instrutora.email

    def get_sigla_status(self, obj):
        return obj.get_sigla_status()


# ==========================================
# PAGAMENTO INSTRUTORA SERIALIZER
# ==========================================

class PagamentoInstrutoraSerializer(serializers.ModelSerializer):
    instrutora_nome = serializers.SerializerMethodField()
    instrutora_email = serializers.ReadOnlyField(source='instrutora.email')
    mes_display = serializers.CharField(source='get_mes_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    aulas = serializers.SerializerMethodField()
    
    class Meta:
        model = PagamentoInstrutora
        fields = [
            'id',
            'instrutora',
            'instrutora_nome',
            'instrutora_email',
            'mes',
            'mes_display',
            'ano',
            'total_aulas',
            'valor_total',
            'status',
            'status_display',
            'data_pagamento',
            'observacoes',
            'aulas',
            'criado_em',
            'atualizado_em',
        ]
        read_only_fields = ['total_aulas', 'valor_total', 'criado_em', 'atualizado_em']
    
    def get_instrutora_nome(self, obj):
        return f"{obj.instrutora.first_name} {obj.instrutora.last_name}".strip() or obj.instrutora.email
    
    def get_aulas(self, obj):
        """Lista resumida das aulas do período"""
        aulas = AulaMinistrada.objects.filter(
            instrutora=obj.instrutora,
            data_aula__year=obj.ano,
            data_aula__month=obj.mes,
            presente=True
        ).order_by('data_aula')
        
        return AulaMinistradaListagemSerializer(aulas, many=True).data


class PagamentoInstrutoraListagemSerializer(serializers.ModelSerializer):
    """Versão simplificada para listagem"""
    instrutora_nome = serializers.SerializerMethodField()
    mes_display = serializers.CharField(source='get_mes_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    
    class Meta:
        model = PagamentoInstrutora
        fields = [
            'id',
            'instrutora_nome',
            'mes',
            'mes_display',
            'ano',
            'total_aulas',
            'valor_total',
            'status',
            'status_display',
            'data_pagamento',
        ]
    
    def get_instrutora_nome(self, obj):
        return f"{obj.instrutora.first_name} {obj.instrutora.last_name}".strip() or obj.instrutora.email