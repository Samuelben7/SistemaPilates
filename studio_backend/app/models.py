from django.db import models
from django.contrib.auth.models import AbstractUser
from django.utils import timezone
from django.core.exceptions import ValidationError
import datetime
from dateutil.relativedelta import relativedelta
from decimal import Decimal
from django.contrib.auth.models import BaseUserManager

class UsuarioManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra_fields):
        if not email:
            raise ValueError("O email é obrigatório")

        email = self.normalize_email(email)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        extra_fields.setdefault("is_active", False)  # importante
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser precisa ter is_staff=True")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser precisa ter is_superuser=True")

        return self._create_user(email, password, **extra_fields)


class Usuario(AbstractUser):
    TIPO_CHOICES = (
        ("estudio", "Estúdio"),
        ("instrutora", "Instrutora"),
        ("aluno", "Aluno"),
    )
    
    username = None
    email = models.EmailField(unique=True)
    cpf_cnpj = models.CharField(max_length=20, blank=True, null=True)
    tipo = models.CharField(max_length=20, choices=TIPO_CHOICES, default="aluno")
    
    # Novos campos opcionais
    data_nascimento = models.DateField("Data de Nascimento", blank=True, null=True)
    cep = models.CharField("CEP", max_length=10, blank=True, null=True)
    estado = models.CharField("Estado", max_length=2, blank=True, null=True)  # UF: SP, RJ, etc
    bairro = models.CharField("Bairro", max_length=100, blank=True, null=True)
    numero = models.CharField("Número", max_length=10, blank=True, null=True)
    complemento = models.CharField("Complemento", max_length=100, blank=True, null=True)

    foto_perfil = models.ImageField(
        upload_to="usuarios/perfil/",
        null=True,
        blank=True
    )

    # ALUNO pertence a UM estúdio
    estudio = models.ForeignKey(
        "Estudio",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="alunos",
    )

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []
    objects = UsuarioManager()

    def __str__(self):
        return f"{self.email} ({self.get_tipo_display()})"


class Estudio(models.Model):
    nome = models.CharField("Nome do estúdio", max_length=255)
    owner = models.ForeignKey(
        Usuario,
        on_delete=models.PROTECT,
        related_name="estudios_donos",
        limit_choices_to={"tipo": "estudio"}
    )
    endereco = models.CharField(max_length=255, blank=True, null=True)
    cnpj = models.CharField("CNPJ", max_length=20, blank=True, null=True)

    logo = models.ImageField(
        upload_to="estudios/logos/",
        null=True,
        blank=True
    )

    criado_em = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return self.nome



class EstudioInstrutora(models.Model):
    estudio = models.ForeignKey(Estudio, on_delete=models.CASCADE, related_name="instrutoras")
    instrutora = models.ForeignKey(
        Usuario,
        on_delete=models.CASCADE,
        limit_choices_to={"tipo": "instrutora"},
        related_name="estudios"
    )

    class Meta:
        unique_together = ("estudio", "instrutora")

    def __str__(self):
        return f"{self.instrutora.email} -> {self.estudio.nome}"



# Disponibilidade por dia da semana para o estúdio
class DiaDisponivel(models.Model):
    DIAS = (
        (0, "Segunda"),
        (1, "Terça"),
        (2, "Quarta"),
        (3, "Quinta"),
        (4, "Sexta"),
        (5, "Sábado"),
        (6, "Domingo"),
    )

    estudio = models.ForeignKey(Estudio, on_delete=models.CASCADE, related_name="dias_disponiveis")
    dia_semana = models.IntegerField("Dia da semana", choices=DIAS)
    ativo = models.BooleanField("Disponível neste dia", default=True)

    class Meta:
        unique_together = ("estudio", "dia_semana")
        verbose_name = "Dia disponível"
        verbose_name_plural = "Dias disponíveis"

    def __str__(self):
        return f"{self.estudio.nome} - {self.get_dia_semana_display()} ({'Ativo' if self.ativo else 'Inativo'})"


class HorarioDisponivel(models.Model):
    dia = models.ForeignKey(DiaDisponivel, on_delete=models.CASCADE, related_name="horarios")
    inicio = models.TimeField("Início")
    fim = models.TimeField("Fim")
    duracao_minutos = models.PositiveIntegerField("Duração (minutos)", default=60)
    capacidade_por_instrutora = models.PositiveIntegerField("Capacidade por instrutora", default=4)

    class Meta:
        verbose_name = "Horário disponível"
        verbose_name_plural = "Horários disponíveis"
        unique_together = ("dia", "inicio", "fim")  # evita duplicados exatos

    def clean(self):
        # 1) início < fim
        if self.inicio >= self.fim:
            raise ValidationError("O horário de início deve ser anterior ao horário de fim.")

        # 2) limitar dentro do dia (00:00–23:59)
        if self.inicio < datetime.time(0, 0) or self.fim > datetime.time(23, 59):
            raise ValidationError("O horário deve estar entre 00:00 e 23:59.")

        # 3) duração deve ser igual à duracao_minutos (ex: 60)
        duracao_real = (datetime.datetime.combine(datetime.date.today(), self.fim) - 
                        datetime.datetime.combine(datetime.date.today(), self.inicio)).seconds // 60
        if duracao_real != self.duracao_minutos:
            raise ValidationError(f"A duração do horário deve ser exatamente {self.duracao_minutos} minutos.")

        # 4) evitar sobreposição com outros horários do mesmo dia
        sobrepostos = HorarioDisponivel.objects.filter(
            dia=self.dia
        ).exclude(pk=self.pk).filter(
            inicio__lt=self.fim,
            fim__gt=self.inicio
        )
        if sobrepostos.exists():
            raise ValidationError("Este horário sobrepõe outro horário existente no mesmo dia.")

    def save(self, *args, **kwargs):
        self.clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.dia.get_dia_semana_display()} - {self.inicio.strftime('%H:%M')} às {self.fim.strftime('%H:%M')} ({self.duracao_minutos}m)"


# Associação de uma instrutora a um horário (uma instrutora pode assumir vários horários; um horário pode ter várias instrutoras)
class AtribuicaoInstrutora(models.Model):
    instrutora = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name="atribuicoes",
                                   limit_choices_to={"tipo": "instrutora"})
    horario = models.ForeignKey(HorarioDisponivel, on_delete=models.CASCADE, related_name="atribuicoes")
    criada_em = models.DateTimeField("Criada em", default=timezone.now)

    class Meta:
        unique_together = ("instrutora", "horario")
        verbose_name = "Atribuição de instrutora"
        verbose_name_plural = "Atribuições de instrutoras"

    def __str__(self):
        return f"{self.instrutora.email} -> {self.horario}"


# Matrícula/Reserva de um aluno em uma atribuição (uma instrutora em um horário)
class Matricula(models.Model):
    aluno = models.ForeignKey(Usuario, on_delete=models.CASCADE, related_name="matriculas",
                              limit_choices_to={"tipo": "aluno"})
    atribuicao = models.ForeignKey(AtribuicaoInstrutora, on_delete=models.CASCADE, related_name="matriculas")
    criada_em = models.DateTimeField("Criada em", default=timezone.now)

    class Meta:
        verbose_name = "Matrícula"
        verbose_name_plural = "Matrículas"

    def clean(self):
        # 1) certificar que o aluno não esteja matriculado em outro instrutor no mesmo horário
        same_slot_conflict = Matricula.objects.filter(
            aluno=self.aluno,
            atribuicao__horario=self.atribuicao.horario
        ).exclude(pk=self.pk).exists()
        if same_slot_conflict:
            raise ValidationError("O aluno já está matriculado em outro instrutor neste mesmo horário.")

        # 2) limitar a quantidade de alunos por atribuição conforme capacidade do horário
        total_matriculas = Matricula.objects.filter(atribuicao=self.atribuicao).exclude(pk=self.pk).count()
        capacidade = self.atribuicao.horario.capacidade_por_instrutora
        if total_matriculas >= capacidade:
            raise ValidationError(f"Capacidade máxima atingida para esta instrutora neste horário ({capacidade} alunos).")

    def save(self, *args, **kwargs):
        self.clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.aluno.email} -> {self.atribuicao}"


# ==========================================
# PLANOS
# ==========================================

class Plano(models.Model):
    """
    Planos que o estúdio oferece (Mensal, Trimestral, etc.)
    """
    TIPO_PLANO_CHOICES = (
        ('fixo', 'Fixo'),  # Dias fixos na semana
        ('rotativo', 'Rotativo'),  # Aulas avulsas/pacotes
    )
    
    PERIODICIDADE_CHOICES = (
        ('diario', 'Diário'),  # 1 dia (rotativo)
        ('semanal', 'Semanal'),  # 1 semana
        ('mensal', 'Mensal'),  # 1 mês
        ('trimestral', 'Trimestral'),  # 3 meses
        ('semestral', 'Semestral'),  # 6 meses
        ('anual', 'Anual'),  # 12 meses
    )
    
    estudio = models.ForeignKey(
        'Estudio',
        on_delete=models.CASCADE,
        related_name='planos'
    )
    
    nome = models.CharField('Nome do Plano', max_length=255)
    # Ex: "Mensal 3x Semana", "Pacote 10 Aulas", "Trimestral 2x"
    
    tipo = models.CharField(
        'Tipo do Plano',
        max_length=20,
        choices=TIPO_PLANO_CHOICES,
        default='fixo'
    )
    
    periodicidade = models.CharField(
        'Periodicidade',
        max_length=20,
        choices=PERIODICIDADE_CHOICES,
        default='mensal'
    )
    
    # PARA PLANOS FIXOS (mensal, trimestral, etc.)
    vezes_por_semana = models.PositiveIntegerField(
        'Vezes por Semana',
        null=True,
        blank=True,
        help_text='Quantidade de aulas por semana (para planos fixos)'
    )
    
    # PARA PLANOS ROTATIVOS (pacotes de aulas)
    quantidade_aulas = models.PositiveIntegerField(
        'Quantidade de Aulas',
        null=True,
        blank=True,
        help_text='Total de aulas no pacote (para planos rotativos)'
    )
    
    # FINANCEIRO
    valor_total = models.DecimalField(
        'Valor Total (R$)',
        max_digits=10,
        decimal_places=2,
        help_text='Valor total do plano'
    )
    
    # Será calculado automaticamente
    valor_por_aula = models.DecimalField(
        'Valor por Aula (R$)',
        max_digits=10,
        decimal_places=2,
        editable=False,
        default=0
    )
    
    duracao_aula_minutos = models.PositiveIntegerField(
        'Duração da Aula (minutos)',
        default=60
    )
    
    ativo = models.BooleanField('Ativo', default=True)
    
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name = 'Plano'
        verbose_name_plural = 'Planos'
        ordering = ['-criado_em']
    
    def clean(self):
        # Validar planos fixos
        if self.tipo == 'fixo':
            if not self.vezes_por_semana:
                raise ValidationError({
                    'vezes_por_semana': 'Planos fixos precisam informar vezes por semana'
                })
            if self.periodicidade == 'diario':
                raise ValidationError({
                    'periodicidade': 'Planos fixos não podem ter periodicidade diária'
                })
        
        # Validar planos rotativos
        if self.tipo == 'rotativo':
            if not self.quantidade_aulas:
                raise ValidationError({
                    'quantidade_aulas': 'Planos rotativos precisam informar quantidade de aulas'
                })
    
    def save(self, *args, **kwargs):
        self.clean()
        self.calcular_valor_por_aula()
        super().save(*args, **kwargs)
    
    def calcular_valor_por_aula(self):
        """
        Calcula o valor por aula baseado no tipo de plano
        """
        if self.tipo == 'fixo':
            # Calcular total de aulas no período
            total_aulas = self.calcular_total_aulas_periodo()
            if total_aulas > 0:
                self.valor_por_aula = self.valor_total / Decimal(total_aulas)
            else:
                self.valor_por_aula = Decimal('0.00')
        
        elif self.tipo == 'rotativo':
            # Para rotativos, divide pelo número de aulas do pacote
            if self.quantidade_aulas and self.quantidade_aulas > 0:
                self.valor_por_aula = self.valor_total / Decimal(self.quantidade_aulas)
            else:
                self.valor_por_aula = Decimal('0.00')
    
    def calcular_total_aulas_periodo(self):
        """
        Calcula quantas aulas terão no período do plano
        """
        if self.tipo == 'rotativo':
            return self.quantidade_aulas or 0
        
        # Para planos fixos
        semanas_por_periodo = {
            'semanal': 1,
            'mensal': 4,  # aproximadamente 4 semanas
            'trimestral': 12,  # 3 meses * 4 semanas
            'semestral': 24,  # 6 meses * 4 semanas
            'anual': 48,  # 12 meses * 4 semanas
        }
        
        semanas = semanas_por_periodo.get(self.periodicidade, 4)
        return semanas * (self.vezes_por_semana or 0)
    
    def calcular_data_fim(self, data_inicio):
        """
        Calcula a data de fim do plano baseado na periodicidade
        """
        if self.periodicidade == 'diario':
            return data_inicio + relativedelta(days=1)
        elif self.periodicidade == 'semanal':
            return data_inicio + relativedelta(weeks=1)
        elif self.periodicidade == 'mensal':
            return data_inicio + relativedelta(months=1)
        elif self.periodicidade == 'trimestral':
            return data_inicio + relativedelta(months=3)
        elif self.periodicidade == 'semestral':
            return data_inicio + relativedelta(months=6)
        elif self.periodicidade == 'anual':
            return data_inicio + relativedelta(years=1)
        return data_inicio
    
    def __str__(self):
        if self.tipo == 'fixo':
            return f"{self.nome} - {self.get_periodicidade_display()} {self.vezes_por_semana}x/semana - R$ {self.valor_total}"
        else:
            return f"{self.nome} - {self.quantidade_aulas} aulas - R$ {self.valor_total}"


# ==========================================
# CONTRATO DE INSTRUTORA (% de pagamento)
# ==========================================

class ContratoInstrutora(models.Model):
    """
    Contrato que define % de pagamento para cada instrutora
    Permite pagamentos diferentes por instrutora
    """
    estudio = models.ForeignKey(
        'Estudio',
        on_delete=models.CASCADE,
        related_name='contratos_instrutoras'
    )
    
    instrutora = models.ForeignKey(
        'Usuario',
        on_delete=models.CASCADE,
        related_name='contratos',
        limit_choices_to={'tipo': 'instrutora'}
    )
    
    percentual_pagamento = models.DecimalField(
        'Percentual de Pagamento (%)',
        max_digits=5,
        decimal_places=2,
        help_text='Ex: 40.00 para 40%'
    )
    
    data_inicio = models.DateField('Data de Início')
    data_fim = models.DateField('Data de Fim', null=True, blank=True)
    
    ativo = models.BooleanField('Ativo', default=True)
    
    observacoes = models.TextField('Observações', blank=True, null=True)
    
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name = 'Contrato de Instrutora'
        verbose_name_plural = 'Contratos de Instrutoras'
        ordering = ['-data_inicio']
    
    def clean(self):
        if self.percentual_pagamento < 0 or self.percentual_pagamento > 100:
            raise ValidationError({
                'percentual_pagamento': 'O percentual deve estar entre 0 e 100'
            })
        
        if self.data_fim and self.data_fim < self.data_inicio:
            raise ValidationError({
                'data_fim': 'Data de fim não pode ser anterior à data de início'
            })
    
    def save(self, *args, **kwargs):
        self.clean()
        super().save(*args, **kwargs)
    
    def __str__(self):
        return f"{self.instrutora.email} - {self.percentual_pagamento}% ({self.data_inicio})"


# ==========================================
# MATRÍCULA DE ALUNO (COM PLANO)
# ==========================================

class MatriculaPlano(models.Model):
    """
    Matrícula do aluno em um plano específico
    Substitui/complementa a tabela Matricula antiga
    """
    aluno = models.ForeignKey(
        'Usuario',
        on_delete=models.CASCADE,
        related_name='matriculas_plano',
        limit_choices_to={'tipo': 'aluno'}
    )
    
    plano = models.ForeignKey(
        Plano,
        on_delete=models.PROTECT,
        related_name='matriculas'
    )
    
    # DATAS
    data_inicio = models.DateField('Data de Início')
    data_fim = models.DateField('Data de Fim')  # Calculado automaticamente
    
    # FINANCEIRO
    valor_pago = models.DecimalField(
        'Valor Pago (R$)',
        max_digits=10,
        decimal_places=2,
        help_text='Valor efetivamente pago pelo aluno'
    )
    
    # STATUS
    STATUS_CHOICES = (
        ('ativo', 'Ativo'),
        ('suspenso', 'Suspenso'),
        ('cancelado', 'Cancelado'),
        ('finalizado', 'Finalizado'),
    )
    
    status = models.CharField(
        'Status',
        max_length=20,
        choices=STATUS_CHOICES,
        default='ativo'
    )
    
    # PARA PLANOS ROTATIVOS (controle de aulas restantes)
    aulas_restantes = models.PositiveIntegerField(
        'Aulas Restantes',
        null=True,
        blank=True,
        help_text='Para planos rotativos'
    )
    
    observacoes = models.TextField('Observações', blank=True, null=True)
    
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name = 'Matrícula com Plano'
        verbose_name_plural = 'Matrículas com Planos'
        ordering = ['-criado_em']
    
    def clean(self):
        if self.data_fim and self.data_fim < self.data_inicio:
            raise ValidationError({
                'data_fim': 'Data de fim não pode ser anterior à data de início'
            })
    
    def save(self, *args, **kwargs):
        # Calcular data_fim automaticamente se não foi informada
        if not self.data_fim:
            self.data_fim = self.plano.calcular_data_fim(self.data_inicio)
        
        # Inicializar aulas restantes para planos rotativos
        if self.plano.tipo == 'rotativo' and not self.aulas_restantes:
            self.aulas_restantes = self.plano.quantidade_aulas
        
        self.clean()
        super().save(*args, **kwargs)
    
    def esta_vigente(self):
        """Verifica se a matrícula está dentro do período de vigência"""
        hoje = timezone.now().date()
        return self.data_inicio <= hoje <= self.data_fim and self.status == 'ativo'
    
    def __str__(self):
        return f"{self.aluno.email} - {self.plano.nome} ({self.data_inicio} até {self.data_fim})"


# ==========================================
# AULA MINISTRADA (Registro de presença/aula dada)
# ==========================================

class AulaMinistrada(models.Model):
    """
    Registro de cada aula que foi ministrada
    Quando a instrutora marca a aula como "dada"
    """

    # Status da aula
    STATUS_AULA_CHOICES = (
        ('aguardando', 'Aguardando Chegar'),  # A - Padrão
        ('finalizada', 'Finalizada'),          # F - Aula dada, conta para pagamento
        ('nao_compareceu', 'Não Compareceu'),  # N - Aula dada, conta para pagamento
        ('ausencia_justificada', 'Ausência Justificada'),  # AJ - Permite reposição
        ('ausencia_profissional', 'Ausência do Profissional'),  # AP - Permite reposição
    )

    matricula_plano = models.ForeignKey(
        MatriculaPlano,
        on_delete=models.CASCADE,
        related_name='aulas_ministradas'
    )

    instrutora = models.ForeignKey(
        'Usuario',
        on_delete=models.PROTECT,
        related_name='aulas_ministradas',
        limit_choices_to={'tipo': 'instrutora'}
    )

    atribuicao = models.ForeignKey(
        'AtribuicaoInstrutora',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='aulas_ministradas',
        help_text='Horário em que a aula foi ministrada'
    )

    data_aula = models.DateField('Data da Aula')
    horario_inicio = models.TimeField('Horário de Início')
    horario_fim = models.TimeField('Horário de Fim')

    # STATUS DA AULA (substitui o campo presente)
    status = models.CharField(
        'Status da Aula',
        max_length=25,
        choices=STATUS_AULA_CHOICES,
        default='aguardando'
    )

    # Campo mantido para compatibilidade (será calculado automaticamente)
    presente = models.BooleanField('Aluno Presente', default=False)

    # Indica se a aula permite reposição
    permite_reposicao = models.BooleanField(
        'Permite Reposição',
        default=False,
        help_text='Indica se o aluno pode fazer reposição desta aula'
    )

    # Indica se a aula foi contabilizada como dada (para pagamento)
    aula_dada = models.BooleanField(
        'Aula Dada',
        default=False,
        help_text='Indica se a aula conta para pagamento da instrutora'
    )

    # VALORES (calculados automaticamente)
    valor_aula = models.DecimalField(
        'Valor da Aula (R$)',
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00')
    )

    valor_instrutora = models.DecimalField(
        'Valor para Instrutora (R$)',
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00')
    )

    percentual_aplicado = models.DecimalField(
        'Percentual Aplicado (%)',
        max_digits=5,
        decimal_places=2,
        default=Decimal('0.00')
    )

    # Valor base por aula do plano no momento do registro
    valor_base_aula_plano = models.DecimalField(
        'Valor Base por Aula do Plano (R$)',
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
        help_text='Valor do plano dividido por vezes de aulas no mês'
    )

    observacoes = models.TextField('Observações', blank=True, null=True)

    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Aula Ministrada'
        verbose_name_plural = 'Aulas Ministradas'
        ordering = ['-data_aula', '-horario_inicio']
        unique_together = ['matricula_plano', 'data_aula', 'horario_inicio']

    def save(self, *args, **kwargs):
        # Atualizar campos baseado no status
        self.atualizar_campos_por_status()

        # Calcular valores apenas se a aula foi dada
        if self.aula_dada:
            self.calcular_valores()

        super().save(*args, **kwargs)

        # Decrementar aulas restantes para planos rotativos
        if self.matricula_plano.plano.tipo == 'rotativo' and self.aula_dada:
            if self.matricula_plano.aulas_restantes and self.matricula_plano.aulas_restantes > 0:
                self.matricula_plano.aulas_restantes -= 1
                self.matricula_plano.save()

    def atualizar_campos_por_status(self):
        """Atualiza campos auxiliares baseado no status"""
        if self.status == 'aguardando':
            self.presente = False
            self.aula_dada = False
            self.permite_reposicao = False
        elif self.status == 'finalizada':
            self.presente = True
            self.aula_dada = True
            self.permite_reposicao = False
        elif self.status == 'nao_compareceu':
            self.presente = False
            self.aula_dada = True  # Conta como aula dada para pagamento
            self.permite_reposicao = False
        elif self.status == 'ausencia_justificada':
            self.presente = False
            self.aula_dada = False  # Não conta para pagamento
            self.permite_reposicao = True  # Permite reposição
        elif self.status == 'ausencia_profissional':
            self.presente = False
            self.aula_dada = False  # Não conta para pagamento
            self.permite_reposicao = True  # Permite reposição

    def calcular_valores(self):
        """Calcula os valores da aula e o que a instrutora vai receber"""
        # Valor por aula do plano
        self.valor_aula = self.matricula_plano.plano.valor_por_aula
        self.valor_base_aula_plano = self.matricula_plano.plano.valor_por_aula

        # Buscar o estúdio do plano
        estudio = self.matricula_plano.plano.estudio

        # Buscar contrato ativo da instrutora NO ESTÚDIO CORRETO
        contrato = ContratoInstrutora.objects.filter(
            instrutora=self.instrutora,
            estudio=estudio,  # Filtrar pelo estúdio correto
            ativo=True,
            data_inicio__lte=self.data_aula
        ).filter(
            models.Q(data_fim__isnull=True) | models.Q(data_fim__gte=self.data_aula)
        ).first()

        if contrato:
            self.percentual_aplicado = contrato.percentual_pagamento
            self.valor_instrutora = (self.valor_aula * self.percentual_aplicado) / Decimal('100.00')
        else:
            # Se não encontrar contrato, usar 0%
            self.percentual_aplicado = Decimal('0.00')
            self.valor_instrutora = Decimal('0.00')

    def get_sigla_status(self):
        """Retorna a sigla do status para exibição"""
        siglas = {
            'aguardando': 'A',
            'finalizada': 'F',
            'nao_compareceu': 'N',
            'ausencia_justificada': 'AJ',
            'ausencia_profissional': 'AP',
        }
        return siglas.get(self.status, 'A')

    def __str__(self):
        return f"{self.matricula_plano.aluno.email} - {self.data_aula} - {self.get_sigla_status()}"


# ==========================================
# PAGAMENTO MENSAL INSTRUTORA (Consolidado)
# ==========================================

class PagamentoInstrutora(models.Model):
    """
    Consolidado mensal de pagamentos das instrutoras
    Agrupa todas as aulas do mês
    """
    instrutora = models.ForeignKey(
        'Usuario',
        on_delete=models.CASCADE,
        related_name='pagamentos',
        limit_choices_to={'tipo': 'instrutora'}
    )
    
    mes = models.PositiveIntegerField('Mês', choices=[
        (1, 'Janeiro'), (2, 'Fevereiro'), (3, 'Março'), (4, 'Abril'),
        (5, 'Maio'), (6, 'Junho'), (7, 'Julho'), (8, 'Agosto'),
        (9, 'Setembro'), (10, 'Outubro'), (11, 'Novembro'), (12, 'Dezembro')
    ])
    ano = models.PositiveIntegerField('Ano')
    
    total_aulas = models.PositiveIntegerField('Total de Aulas', default=0)
    valor_total = models.DecimalField(
        'Valor Total (R$)',
        max_digits=10,
        decimal_places=2,
        default=0
    )
    
    STATUS_CHOICES = (
        ('pendente', 'Pendente'),
        ('pago', 'Pago'),
        ('cancelado', 'Cancelado'),
    )
    
    status = models.CharField(
        'Status',
        max_length=20,
        choices=STATUS_CHOICES,
        default='pendente'
    )
    
    data_pagamento = models.DateField('Data do Pagamento', null=True, blank=True)
    
    observacoes = models.TextField('Observações', blank=True, null=True)
    
    criado_em = models.DateTimeField(auto_now_add=True)
    atualizado_em = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name = 'Pagamento de Instrutora'
        verbose_name_plural = 'Pagamentos de Instrutoras'
        unique_together = ['instrutora', 'mes', 'ano']
        ordering = ['-ano', '-mes']
    
    def calcular_total(self):
        """Recalcula o total baseado nas aulas ministradas"""
        aulas = AulaMinistrada.objects.filter(
            instrutora=self.instrutora,
            data_aula__year=self.ano,
            data_aula__month=self.mes,
            presente=True
        )
        
        self.total_aulas = aulas.count()
        self.valor_total = sum(aula.valor_instrutora for aula in aulas)
        self.save()
    
    def __str__(self):
        return f"{self.instrutora.email} - {self.get_mes_display()}/{self.ano} - R$ {self.valor_total}"