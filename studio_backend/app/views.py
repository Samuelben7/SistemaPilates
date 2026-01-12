from rest_framework import viewsets, permissions
from .models import (
    Estudio, Usuario, EstudioInstrutora,
    DiaDisponivel, HorarioDisponivel,
    AtribuicaoInstrutora, Matricula, Plano,
    ContratoInstrutora,
    MatriculaPlano,
    AulaMinistrada,
    PagamentoInstrutora
)
from django.utils import timezone
from django.db.models import Sum, Count, Q, F
from django.db.models.functions import TruncMonth, TruncDay
from decimal import Decimal
import calendar
from datetime import datetime, timedelta
from .serializers import *
from .permissions import IsEstudioOwner
from django.contrib.auth import authenticate
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.tokens import RefreshToken
from django.contrib.sites.shortcuts import get_current_site
from django.template.loader import render_to_string
from django.utils.http import urlsafe_base64_encode
from django.utils.encoding import force_bytes
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import EmailMessage
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from .serializers import RegisterSerializer
from .models import Usuario, Estudio
from django.shortcuts import redirect
from django.utils.http import urlsafe_base64_decode
from rest_framework.exceptions import PermissionDenied

# ---------------------------
# ESTÚDIO
# -from rest_framework import viewsets, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from .models import (
    Usuario, Estudio, EstudioInstrutora,
    DiaDisponivel, HorarioDisponivel,
    AtribuicaoInstrutora, Matricula
)
from .serializers import (
    # Serializers originais
    UsuarioSerializer,
    EstudioSerializer,
    EstudioInstrutoraSerializer,
    DiaDisponivelSerializer,
    HorarioDisponivelSerializer,
    AtribuicaoInstrutoraSerializer,
    MatriculaSerializer,
    # Novos serializers otimizados
    InstrutoraDetalhadaSerializer,
    InstrutoraListagemSerializer,
    AlunoSimplificadoSerializer,
)


# ---------------------------
# ESTÚDIO
# ---------------------------
class EstudioViewSet(viewsets.ModelViewSet):
    serializer_class = EstudioSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_permissions(self):
        if self.action in ["update", "partial_update", "destroy", "retrieve"]:
            return [IsEstudioOwner()]
        return [permissions.IsAuthenticated()]

    def get_queryset(self):
        return Estudio.objects.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


# ---------------------------
# INSTRUTORAS (VERSÃO OTIMIZADA)
# ---------------------------
class InstrutoraViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        """
        Usa serializer detalhado para retrieve
        e simplificado para list
        """
        if self.action == 'retrieve':
            return InstrutoraDetalhadaSerializer
        elif self.action == 'list':
            return InstrutoraListagemSerializer
        return UsuarioSerializer

    def get_queryset(self):
        user = self.request.user

        # Instrutora → só ela mesma
        if user.tipo == "instrutora":
            return Usuario.objects.filter(id=user.id)

        # Estúdio → instrutoras do estúdio
        if user.tipo == "estudio":
            estudio = user.estudios_donos.first()
            return Usuario.objects.filter(
                tipo="instrutora",
                estudios__estudio=estudio
            ).prefetch_related(
                'atribuicoes__horario__dia',
                'atribuicoes__matriculas__aluno',
                'estudios__estudio'
            )

        return Usuario.objects.none()

    def perform_create(self, serializer):
        if self.request.user.tipo != "estudio":
            raise PermissionDenied("Apenas estúdios podem criar instrutoras")

        estudio = self.request.user.estudios_donos.first()
        user = serializer.save(tipo="instrutora")
        EstudioInstrutora.objects.create(estudio=estudio, instrutora=user)

    def perform_update(self, serializer):
        user = self.request.user
        obj = self.get_object()

        if user.tipo == "instrutora" and obj.id != user.id:
            raise PermissionDenied("Você só pode editar seu próprio perfil.")

        serializer.save()

    @action(detail=True, methods=['get'])
    def agenda_completa(self, request, pk=None):
        """
        Endpoint customizado para retornar apenas a agenda
        GET /api/instrutoras/{id}/agenda_completa/
        """
        instrutora = self.get_object()
        serializer = InstrutoraDetalhadaSerializer(
            instrutora,
            context={'request': request}
        )
        return Response({
            'instrutora_id': instrutora.id,
            'nome': f"{instrutora.first_name} {instrutora.last_name}",
            'agenda': serializer.data['agenda'],
            'estatisticas': {
                'total_horarios': serializer.data['total_horarios'],
                'total_alunos': serializer.data['total_alunos'],
                'total_vagas': serializer.data['total_vagas'],
                'total_vagas_ocupadas': serializer.data['total_vagas_ocupadas'],
                'total_vagas_disponiveis': serializer.data['total_vagas_disponiveis'],
            }
        })

    @action(detail=True, methods=['get'])
    def alunos(self, request, pk=None):
        """
        Lista todos os alunos de uma instrutora
        GET /api/instrutoras/{id}/alunos/
        """
        instrutora = self.get_object()
        alunos = Usuario.objects.filter(
            matriculas__atribuicao__instrutora=instrutora
        ).distinct()
        
        serializer = AlunoSimplificadoSerializer(
            alunos,
            many=True,
            context={'request': request}
        )
        return Response(serializer.data)


# ---------------------------
# ALUNOS (VERSÃO OTIMIZADA)
# ---------------------------
class AlunoViewSet(viewsets.ModelViewSet):
    serializer_class = UsuarioSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user

        # Aluno → só ele mesmo
        if user.tipo == "aluno":
            return Usuario.objects.filter(id=user.id)

        # Estúdio → alunos do estúdio
        if user.tipo == "estudio":
            estudio = user.estudios_donos.first()
            return Usuario.objects.filter(
                tipo="aluno",
                estudio=estudio
            ).prefetch_related('matriculas__atribuicao__instrutora')

        return Usuario.objects.none()

    def perform_create(self, serializer):
        if self.request.user.tipo != "estudio":
            raise PermissionDenied("Apenas estúdios podem criar alunos")

        estudio = self.request.user.estudios_donos.first()
        serializer.save(tipo="aluno", estudio=estudio)

    def perform_update(self, serializer):
        user = self.request.user
        obj = self.get_object()

        if user.tipo == "aluno" and obj.id != user.id:
            raise PermissionDenied("Você só pode editar seu próprio perfil.")

        serializer.save()

    @action(detail=True, methods=['get'])
    def horarios(self, request, pk=None):
        """
        Lista todos os horários em que o aluno está matriculado
        GET /api/alunos/{id}/horarios/
        """
        aluno = self.get_object()
        matriculas = Matricula.objects.filter(
            aluno=aluno
        ).select_related(
            'atribuicao__instrutora',
            'atribuicao__horario__dia'
        )
        
        horarios_data = []
        for matricula in matriculas:
            horario = matricula.atribuicao.horario
            instrutora = matricula.atribuicao.instrutora
            
            horarios_data.append({
                'matricula_id': matricula.id,
                'dia_semana': horario.dia.get_dia_semana_display(),
                'horario': f"{horario.inicio.strftime('%H:%M')} às {horario.fim.strftime('%H:%M')}",
                'instrutora': {
                    'id': instrutora.id,
                    'nome': f"{instrutora.first_name} {instrutora.last_name}",
                    'email': instrutora.email,
                }
            })
        
        return Response(horarios_data)


# ---------------------------
# DIAS DISPONÍVEIS
# ---------------------------
class DiaDisponivelViewSet(viewsets.ModelViewSet):
    serializer_class = DiaDisponivelSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        estudio = self.request.user.estudios_donos.first()
        return DiaDisponivel.objects.filter(estudio=estudio)

    def perform_create(self, serializer):
        estudio = self.request.user.estudios_donos.first()
        serializer.save(estudio=estudio)


# ---------------------------
# HORÁRIOS DISPONÍVEIS
# ---------------------------
class HorarioDisponivelViewSet(viewsets.ModelViewSet):
    serializer_class = HorarioDisponivelSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        estudio = self.request.user.estudios_donos.first()
        return HorarioDisponivel.objects.filter(
            dia__estudio=estudio
        )

    def perform_create(self, serializer):
        serializer.save()

    @action(detail=True, methods=['get'])
    def vagas(self, request, pk=None):
        """
        Retorna informações sobre vagas de um horário específico
        GET /api/horarios/{id}/vagas/
        """
        horario = self.get_object()
        
        # Calcula vagas por instrutora atribuída
        atribuicoes_info = []
        for atribuicao in horario.atribuicoes.all():
            total_matriculas = atribuicao.matriculas.count()
            atribuicoes_info.append({
                'atribuicao_id': atribuicao.id,
                'instrutora': {
                    'id': atribuicao.instrutora.id,
                    'nome': f"{atribuicao.instrutora.first_name} {atribuicao.instrutora.last_name}",
                },
                'vagas_totais': horario.capacidade_por_instrutora,
                'vagas_ocupadas': total_matriculas,
                'vagas_disponiveis': horario.capacidade_por_instrutora - total_matriculas,
            })
        
        return Response({
            'horario_id': horario.id,
            'dia': horario.dia.get_dia_semana_display(),
            'horario': f"{horario.inicio.strftime('%H:%M')} às {horario.fim.strftime('%H:%M')}",
            'capacidade_por_instrutora': horario.capacidade_por_instrutora,
            'instrutoras': atribuicoes_info,
        })


# ---------------------------
# ATRIBUIÇÃO DE INSTRUTORA
# ---------------------------
class AtribuicaoInstrutoraViewSet(viewsets.ModelViewSet):
    serializer_class = AtribuicaoInstrutoraSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        estudio = self.request.user.estudios_donos.first()
        qs = AtribuicaoInstrutora.objects.filter(
            horario__dia__estudio=estudio
        ).select_related('instrutora', 'horario__dia')

        # Filtrar por instrutora se parâmetro fornecido
        instrutora_id = self.request.query_params.get('instrutora')
        if instrutora_id:
            qs = qs.filter(instrutora_id=instrutora_id)

        return qs

    def perform_create(self, serializer):
        serializer.save()


# ---------------------------
# MATRÍCULA
# ---------------------------
class MatriculaViewSet(viewsets.ModelViewSet):
    serializer_class = MatriculaSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        
        # Estúdio vê todas as matrículas do estúdio
        if user.tipo == "estudio":
            estudio = user.estudios_donos.first()
            return Matricula.objects.filter(
                atribuicao__horario__dia__estudio=estudio
            ).select_related(
                'aluno',
                'atribuicao__instrutora',
                'atribuicao__horario__dia'
            )
        
        # Instrutora vê apenas matrículas dela
        elif user.tipo == "instrutora":
            return Matricula.objects.filter(
                atribuicao__instrutora=user
            ).select_related(
                'aluno',
                'atribuicao__horario__dia'
            )
        
        # Aluno vê apenas suas próprias matrículas
        elif user.tipo == "aluno":
            return Matricula.objects.filter(
                aluno=user
            ).select_related(
                'atribuicao__instrutora',
                'atribuicao__horario__dia'
            )
        
        return Matricula.objects.none()

    def perform_create(self, serializer):
        serializer.save()

    @action(detail=False, methods=['get'])
    def por_instrutora(self, request):
        """
        Retorna matrículas agrupadas por instrutora
        GET /api/matriculas/por_instrutora/
        """
        estudio = request.user.estudios_donos.first()
        instrutoras = Usuario.objects.filter(
            tipo="instrutora",
            estudios__estudio=estudio
        )
        
        resultado = []
        for instrutora in instrutoras:
            matriculas = Matricula.objects.filter(
                atribuicao__instrutora=instrutora
            ).select_related('aluno', 'atribuicao__horario__dia')
            
            resultado.append({
                'instrutora': {
                    'id': instrutora.id,
                    'nome': f"{instrutora.first_name} {instrutora.last_name}",
                },
                'total_alunos': matriculas.values('aluno').distinct().count(),
                'total_matriculas': matriculas.count(),
            })
        
        return Response(resultado)




class RegisterView(APIView):
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)

        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        user = serializer.save()

        # Criar estúdio se for o caso
        if user.tipo == "estudio":
            Estudio.objects.create(owner=user, nome="Meu Estúdio")

        # ← ADICIONE ESTE SAVE EXPLÍCITO
        user.save()
        
        # Agora sim gerar UID e TOKEN
        uid = urlsafe_base64_encode(str(user.pk).encode('utf-8'))
        token = default_token_generator.make_token(user)

        # Email
        current_site = get_current_site(request)
        mail_subject = "Ative sua conta"
        message = render_to_string("account/activation_email.html", {
            "user": user,
            "domain": current_site.domain,
            "uid": uid,
            "token": token,
        })

        email_message = EmailMessage(
            subject=mail_subject,
            body=message,
            to=[user.email]
        )
        email_message.content_subtype = "html"
        email_message.send()

        return Response(
            {"message": "Usuário criado. Verifique seu e-mail para ativação."},
            status=status.HTTP_201_CREATED
        )


from django.utils.http import urlsafe_base64_decode
from django.shortcuts import render

class ActivateView(APIView):
    permission_classes = []  # Permitir acesso sem autenticação

    def get(self, request, uid, token):
        try:
            user_id = urlsafe_base64_decode(uid).decode('utf-8')
            user = Usuario.objects.get(pk=user_id)
        except (TypeError, ValueError, OverflowError, Usuario.DoesNotExist):
            user = None

        if user and default_token_generator.check_token(user, token):
            user.is_active = True
            user.save()
            return render(request, 'account/activation_success.html')
        else:
            return render(request, 'account/activation_error.html')




class LogoutView(APIView):
    def post(self, request):
        try:
            refresh = request.data["refresh"]
            token = RefreshToken(refresh)
            token.blacklist()
            return Response({"message": "Logout efetuado"})
        except Exception:
            return Response({"error": "Token inválido"}, status=400)



class LoginView(APIView):
    def post(self, request):
        serializer = LoginSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]

        print("=" * 50)
        print("🔍 USUÁRIO AUTENTICADO:", user.email)
        print("🔍 TIPO:", user.tipo)
        print("=" * 50)
        
        refresh = RefreshToken.for_user(user)
        
        # Preparar dados do usuário
        user_data = {
            "user_id": user.id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "tipo": user.tipo,
            "data_nascimento": user.data_nascimento,
            "cep": user.cep,
            "estado": user.estado,
            "bairro":user.bairro,
            "numero": user.numero,
            "complemento": user.complemento,
            "cpf_cnpj": user.cpf_cnpj,
            "foto_perfil": request.build_absolute_uri(user.foto_perfil.url) if user.foto_perfil else None,
        }
        
        print("📦 USER_DATA:", user_data)
        
        # Buscar dados do(s) estúdio(s)
        estudio_data = None
        estudios_list = []
        
        if user.tipo == "estudio":
            print("🏢 Buscando estúdio do owner...")
            try:
                estudio = Estudio.objects.get(owner=user)
                estudio_data = {
                    "id": estudio.id,
                    "nome": estudio.nome,
                    "endereco": estudio.endereco,
                    "cnpj": estudio.cnpj,
                    "logo_url": request.build_absolute_uri(estudio.logo.url) if estudio.logo else None,
                    "criado_em": estudio.criado_em,
                }
                print("✅ ESTÚDIO ENCONTRADO:", estudio_data)
            except Estudio.DoesNotExist:
                print("❌ Estúdio NÃO encontrado")
                estudio_data = None
                
        elif user.tipo == "instrutora":
            print("👩‍🏫 Buscando estúdios da instrutora...")
            vinculos = EstudioInstrutora.objects.filter(instrutora=user).select_related('estudio')
            estudios_list = [
                {
                    "id": vinculo.estudio.id,
                    "nome": vinculo.estudio.nome,
                    "endereco": vinculo.estudio.endereco,
                    "cnpj": vinculo.estudio.cnpj,
                    "logo_url": request.build_absolute_uri(vinculo.estudio.logo.url) if vinculo.estudio.logo else None,
                }
                for vinculo in vinculos
            ]
            if len(estudios_list) == 1:
                estudio_data = estudios_list[0]
            print(f"✅ {len(estudios_list)} estúdio(s) encontrado(s)")

        elif user.tipo == "aluno" and user.estudio:
            print("🎓 Buscando estúdio do aluno...")
            estudio = user.estudio
            estudio_data = {
                "id": estudio.id,
                "nome": estudio.nome,
                "endereco": estudio.endereco,
                "cnpj": estudio.cnpj,
                "logo_url": request.build_absolute_uri(estudio.logo.url) if estudio.logo else None,
            }
            print("✅ ESTÚDIO DO ALUNO:", estudio_data)
        
        response_data = {
            "refresh": str(refresh),
            "access": str(refresh.access_token),
            "user": user_data,
            "estudio": estudio_data,
        }
        
        if user.tipo == "instrutora" and estudios_list:
            response_data["estudios"] = estudios_list
        
        print("=" * 50)
        print("📤 RESPONSE_DATA COMPLETO:")
        import json
        print(json.dumps(response_data, indent=2, default=str))
        print("=" * 50)
          
        return Response(response_data)



# ==========================================
# PLANOS
# ==========================================

class PlanoViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    
    def get_serializer_class(self):
        if self.action == 'list':
            return PlanoListagemSerializer
        return PlanoSerializer
    
    def get_queryset(self):
        user = self.request.user
        
        # Apenas estúdios podem gerenciar planos
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
            return Plano.objects.filter(estudio=estudio)
        
        # Instrutoras e alunos podem ver os planos do estúdio
        elif user.tipo == 'instrutora':
            relacao = user.estudios.first()
            if relacao:
                return Plano.objects.filter(estudio=relacao.estudio, ativo=True)
        
        elif user.tipo == 'aluno':
            if user.estudio:
                return Plano.objects.filter(estudio=user.estudio, ativo=True)
        
        return Plano.objects.none()
    
    def perform_create(self, serializer):
        user = self.request.user
        
        if user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem criar planos")
        
        estudio = user.estudios_donos.first()
        if not estudio:
            raise PermissionDenied("Usuário não possui estúdio vinculado")
        
        serializer.save(estudio=estudio)
    
    def perform_update(self, serializer):
        user = self.request.user
        
        if user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem editar planos")
        
        serializer.save()
    
    def perform_destroy(self, instance):
        user = self.request.user
        
        if user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem excluir planos")
        
        # Verificar se tem matrículas ativas
        if instance.matriculas.filter(status='ativo').exists():
            raise PermissionDenied("Não é possível excluir planos com matrículas ativas")
        
        instance.delete()
    
    @action(detail=True, methods=['get'])
    def estatisticas(self, request, pk=None):
        """
        Estatísticas do plano
        GET /api/planos/{id}/estatisticas/
        """
        plano = self.get_object()
        
        total_matriculas = plano.matriculas.count()
        matriculas_ativas = plano.matriculas.filter(status='ativo').count()
        
        return Response({
            'plano_id': plano.id,
            'nome': plano.nome,
            'total_matriculas': total_matriculas,
            'matriculas_ativas': matriculas_ativas,
            'valor_total': plano.valor_total,
            'valor_por_aula': plano.valor_por_aula,
        })


# ==========================================
# CONTRATOS DE INSTRUTORA
# ==========================================

class ContratoInstrutoraViewSet(viewsets.ModelViewSet):
    serializer_class = ContratoInstrutoraSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_queryset(self):
        user = self.request.user
        
        # Estúdio vê todos os contratos
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
            return ContratoInstrutora.objects.filter(estudio=estudio)
        
        # Instrutora vê apenas seus contratos
        elif user.tipo == 'instrutora':
            return ContratoInstrutora.objects.filter(instrutora=user)
        
        return ContratoInstrutora.objects.none()
    
    def perform_create(self, serializer):
        user = self.request.user
        
        if user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem criar contratos")
        
        estudio = user.estudios_donos.first()
        serializer.save(estudio=estudio)
    
    def perform_update(self, serializer):
        user = self.request.user
        
        if user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem editar contratos")
        
        serializer.save()
    
    @action(detail=False, methods=['get'])
    def vigentes(self, request):
        """
        Lista contratos vigentes
        GET /api/contratos_instrutoras/vigentes/
        """
        hoje = timezone.now().date()
        contratos = self.get_queryset().filter(
            ativo=True,
            data_inicio__lte=hoje
        ).filter(
            Q(data_fim__isnull=True) | Q(data_fim__gte=hoje)
        )
        
        serializer = self.get_serializer(contratos, many=True)
        return Response(serializer.data)


# ==========================================
# MATRÍCULAS COM PLANO
# ==========================================

class MatriculaPlanoViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    
    def get_serializer_class(self):
        if self.action == 'list':
            return MatriculaPlanoListagemSerializer
        return MatriculaPlanoSerializer
    
    def get_queryset(self):
        user = self.request.user
        
        # Estúdio vê todas as matrículas
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
            return MatriculaPlano.objects.filter(
                plano__estudio=estudio
            ).select_related('aluno', 'plano')
        
        # Instrutora vê matrículas dos alunos dela
        elif user.tipo == 'instrutora':
            return MatriculaPlano.objects.filter(
                aulas_ministradas__instrutora=user
            ).distinct().select_related('aluno', 'plano')
        
        # Aluno vê apenas suas matrículas
        elif user.tipo == 'aluno':
            return MatriculaPlano.objects.filter(
                aluno=user
            ).select_related('plano')
        
        return MatriculaPlano.objects.none()
    
    def perform_create(self, serializer):
        user = self.request.user
        
        if user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem criar matrículas")
        
        serializer.save()
    
    @action(detail=False, methods=['get'])
    def ativas(self, request):
        """
        Lista matrículas ativas
        GET /api/matriculas_plano/ativas/
        """
        hoje = timezone.now().date()
        matriculas = self.get_queryset().filter(
            status='ativo',
            data_inicio__lte=hoje,
            data_fim__gte=hoje
        )
        
        serializer = self.get_serializer(matriculas, many=True)
        return Response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def renovar(self, request, pk=None):
        """
        Renova uma matrícula
        POST /api/matriculas_plano/{id}/renovar/
        """
        if request.user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem renovar matrículas")
        
        matricula_antiga = self.get_object()
        
        # Criar nova matrícula a partir da antiga
        nova_matricula = MatriculaPlano.objects.create(
            aluno=matricula_antiga.aluno,
            plano=matricula_antiga.plano,
            data_inicio=matricula_antiga.data_fim + timezone.timedelta(days=1),
            valor_pago=request.data.get('valor_pago', matricula_antiga.valor_pago),
            observacoes=f"Renovação da matrícula #{matricula_antiga.id}"
        )
        
        # Finalizar matrícula antiga
        matricula_antiga.status = 'finalizado'
        matricula_antiga.save()
        
        serializer = self.get_serializer(nova_matricula)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


# ==========================================
# AULAS MINISTRADAS
# ==========================================

class AulaMinistradaViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    
    def get_serializer_class(self):
        if self.action == 'list':
            return AulaMinistradaListagemSerializer
        return AulaMinistradaSerializer
    
    def get_queryset(self):
        user = self.request.user
        
        # Estúdio vê todas as aulas
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
            return AulaMinistrada.objects.filter(
                matricula_plano__plano__estudio=estudio
            ).select_related('matricula_plano__aluno', 'instrutora')
        
        # Instrutora vê apenas suas aulas
        elif user.tipo == 'instrutora':
            return AulaMinistrada.objects.filter(
                instrutora=user
            ).select_related('matricula_plano__aluno')
        
        # Aluno vê apenas suas aulas
        elif user.tipo == 'aluno':
            return AulaMinistrada.objects.filter(
                matricula_plano__aluno=user
            ).select_related('instrutora')
        
        return AulaMinistrada.objects.none()
    
    def perform_create(self, serializer):
        """
        Instrutora marca aula como ministrada
        """
        user = self.request.user
        
        if user.tipo != 'instrutora':
            raise PermissionDenied("Apenas instrutoras podem registrar aulas")
        
        serializer.save(instrutora=user)
    
    @action(detail=False, methods=['get'])
    def por_mes(self, request):
        """
        Aulas agrupadas por mês
        GET /api/aulas_ministradas/por_mes/?mes=12&ano=2025
        """
        mes = request.query_params.get('mes')
        ano = request.query_params.get('ano')
        
        if not mes or not ano:
            return Response(
                {'error': 'Informe mes e ano'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        aulas = self.get_queryset().filter(
            data_aula__month=mes,
            data_aula__year=ano
        )
        
        serializer = self.get_serializer(aulas, many=True)
        return Response(serializer.data)
    
    @action(detail=False, methods=['post'])
    def marcar_presenca(self, request):
        """
        Marca presença em massa
        POST /api/aulas_ministradas/marcar_presenca/
        Body: {
            "matriculas": [1, 2, 3],
            "data_aula": "2025-12-30",
            "horario_inicio": "08:00",
            "horario_fim": "09:00",
            "atribuicao": 25,
            "presente": true
        }
        """
        if request.user.tipo != 'instrutora':
            raise PermissionDenied("Apenas instrutoras podem marcar presença")

        matriculas_ids = request.data.get('matriculas', [])
        data_aula = request.data.get('data_aula')
        horario_inicio = request.data.get('horario_inicio')
        horario_fim = request.data.get('horario_fim')
        atribuicao_id = request.data.get('atribuicao')
        presente = request.data.get('presente', True)

        aulas_criadas = []

        for matricula_id in matriculas_ids:
            try:
                matricula = MatriculaPlano.objects.get(id=matricula_id)

                # Verificar se já existe aula para evitar constraint violation
                aula_existente = AulaMinistrada.objects.filter(
                    matricula_plano=matricula,
                    data_aula=data_aula,
                    horario_inicio=horario_inicio
                ).first()

                if aula_existente:
                    # Atualizar aula existente
                    aula_existente.status = 'finalizada' if presente else 'nao_compareceu'
                    aula_existente.instrutora = request.user
                    aula_existente.atribuicao_id = atribuicao_id
                    aula_existente.horario_fim = horario_fim
                    aula_existente.save()
                    aulas_criadas.append(aula_existente)
                else:
                    # Criar nova aula
                    aula = AulaMinistrada.objects.create(
                        matricula_plano=matricula,
                        instrutora=request.user,
                        atribuicao_id=atribuicao_id,
                        data_aula=data_aula,
                        horario_inicio=horario_inicio,
                        horario_fim=horario_fim,
                        status='finalizada' if presente else 'nao_compareceu'
                    )
                    aulas_criadas.append(aula)

            except Exception as e:
                continue

        serializer = AulaMinistradaSerializer(aulas_criadas, many=True, context={'request': request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def atualizar_status(self, request, pk=None):
        """
        Atualiza o status de uma aula específica
        POST /api/aulas_ministradas/{id}/atualizar_status/
        Body: {
            "status": "finalizada"  # aguardando, finalizada, nao_compareceu, ausencia_justificada, ausencia_profissional
        }
        """
        if request.user.tipo not in ['instrutora', 'estudio']:
            raise PermissionDenied("Apenas instrutoras ou estúdios podem atualizar status")

        aula = self.get_object()
        novo_status = request.data.get('status')

        status_validos = ['aguardando', 'finalizada', 'nao_compareceu', 'ausencia_justificada', 'ausencia_profissional']
        if novo_status not in status_validos:
            return Response(
                {'error': f'Status inválido. Use: {", ".join(status_validos)}'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Verificar se instrutora só pode atualizar suas próprias aulas
        if request.user.tipo == 'instrutora' and aula.instrutora != request.user:
            raise PermissionDenied("Você só pode atualizar status de suas próprias aulas")

        aula.status = novo_status
        aula.save()

        serializer = AulaMinistradaSerializer(aula, context={'request': request})
        return Response(serializer.data)

    @action(detail=False, methods=['post'])
    def registrar_aula(self, request):
        """
        Registra uma nova aula com status
        POST /api/aulas_ministradas/registrar_aula/
        Body: {
            "matricula_plano": 1,
            "atribuicao": 25,
            "data_aula": "2025-12-30",
            "horario_inicio": "08:00",
            "horario_fim": "09:00",
            "status": "aguardando"
        }
        """
        if request.user.tipo not in ['instrutora', 'estudio']:
            raise PermissionDenied("Apenas instrutoras ou estúdios podem registrar aulas")

        matricula_id = request.data.get('matricula_plano')
        atribuicao_id = request.data.get('atribuicao')
        data_aula = request.data.get('data_aula')
        horario_inicio = request.data.get('horario_inicio')
        horario_fim = request.data.get('horario_fim')
        novo_status = request.data.get('status', 'aguardando')

        try:
            matricula = MatriculaPlano.objects.get(id=matricula_id)

            # Buscar instrutora (se for estúdio, pega da atribuição)
            if request.user.tipo == 'estudio':
                atribuicao = AtribuicaoInstrutora.objects.get(id=atribuicao_id)
                instrutora = atribuicao.instrutora
            else:
                instrutora = request.user

            # Verificar se já existe aula registrada para este aluno/dia/horário
            # A constraint unique_together é: (matricula_plano, data_aula, horario_inicio)
            aula_existente = AulaMinistrada.objects.filter(
                matricula_plano=matricula,
                data_aula=data_aula,
                horario_inicio=horario_inicio
            ).first()

            if aula_existente:
                # Só permite atualizar se ainda estiver como 'aguardando'
                if aula_existente.status != 'aguardando' and aula_existente.status != novo_status:
                    return Response(
                        {'error': f'Esta aula já foi registrada como "{aula_existente.get_status_display()}". Não é possível alterar.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )
                # Atualizar status da aula existente
                aula_existente.status = novo_status
                aula_existente.save()
                aula = aula_existente
            else:
                # Criar nova aula
                aula = AulaMinistrada.objects.create(
                    matricula_plano=matricula,
                    instrutora=instrutora,
                    atribuicao_id=atribuicao_id,
                    data_aula=data_aula,
                    horario_inicio=horario_inicio,
                    horario_fim=horario_fim,
                    status=novo_status
                )

            serializer = AulaMinistradaSerializer(aula, context={'request': request})
            return Response(serializer.data, status=status.HTTP_201_CREATED)

        except MatriculaPlano.DoesNotExist:
            return Response(
                {'error': 'Matrícula não encontrada'},
                status=status.HTTP_404_NOT_FOUND
            )
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_400_BAD_REQUEST
            )

    @action(detail=False, methods=['get'])
    def consultar_status(self, request):
        """
        Consulta o status de uma aula específica
        GET /api/aulas_ministradas/consultar_status/?matricula_plano=1&instrutora=2&data_aula=2025-01-03&horario_inicio=08:00
        """
        matricula_id = request.query_params.get('matricula_plano')
        instrutora_id = request.query_params.get('instrutora')
        data_aula = request.query_params.get('data_aula')
        horario_inicio = request.query_params.get('horario_inicio')

        if not all([matricula_id, instrutora_id, data_aula, horario_inicio]):
            return Response({'status': 'aguardando', 'aula_existe': False})

        aula = AulaMinistrada.objects.filter(
            matricula_plano_id=matricula_id,
            instrutora_id=instrutora_id,
            data_aula=data_aula,
            horario_inicio=horario_inicio
        ).first()

        if aula:
            return Response({
                'status': aula.status,
                'status_display': aula.get_status_display(),
                'aula_existe': True,
                'aula_dada': aula.aula_dada,
                'pode_editar': aula.status == 'aguardando',
            })
        else:
            return Response({
                'status': 'aguardando',
                'aula_existe': False,
                'pode_editar': True,
            })

    @action(detail=False, methods=['post'])
    def recalcular_valores(self, request):
        """
        Recalcula os valores de todas as aulas dadas (para corrigir aulas existentes)
        POST /api/aulas_ministradas/recalcular_valores/
        """
        if request.user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem recalcular valores")

        estudio = request.user.estudios_donos.first()
        if not estudio:
            return Response(
                {'error': 'Estúdio não encontrado'},
                status=status.HTTP_404_NOT_FOUND
            )

        # Buscar todas as aulas dadas do estúdio
        aulas = AulaMinistrada.objects.filter(
            matricula_plano__plano__estudio=estudio,
            aula_dada=True
        )

        total_recalculadas = 0
        for aula in aulas:
            valor_antigo = aula.valor_instrutora
            aula.calcular_valores()
            aula.save(update_fields=['valor_aula', 'valor_base_aula_plano', 'valor_instrutora', 'percentual_aplicado'])
            if aula.valor_instrutora != valor_antigo:
                total_recalculadas += 1

        return Response({
            'message': f'{total_recalculadas} aulas recalculadas com sucesso',
            'total_aulas': aulas.count()
        })

    @action(detail=False, methods=['get'])
    def relatorio_instrutora(self, request):
        """
        Gera dados do relatório para uma instrutora
        GET /api/aulas_ministradas/relatorio_instrutora/?instrutora_id=1&mes=1&ano=2026
        """
        user = request.user
        instrutora_id = request.query_params.get('instrutora_id')
        mes = request.query_params.get('mes')
        ano = request.query_params.get('ano')

        if not mes or not ano:
            return Response(
                {'error': 'Informe mes e ano'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Determinar a instrutora
        if user.tipo == 'estudio':
            if not instrutora_id:
                return Response(
                    {'error': 'Informe instrutora_id'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            estudio = user.estudios_donos.first()
            try:
                instrutora = Usuario.objects.get(id=instrutora_id, tipo='instrutora')
            except Usuario.DoesNotExist:
                return Response(
                    {'error': 'Instrutora não encontrada'},
                    status=status.HTTP_404_NOT_FOUND
                )
        elif user.tipo == 'instrutora':
            instrutora = user
            estudio = user.estudios.select_related('estudio').first()
            estudio = estudio.estudio if estudio else None
        else:
            raise PermissionDenied("Sem permissão para acessar este relatório")

        # Buscar aulas da instrutora no período
        aulas = AulaMinistrada.objects.filter(
            instrutora=instrutora,
            data_aula__month=mes,
            data_aula__year=ano,
            aula_dada=True
        ).select_related(
            'matricula_plano__aluno',
            'matricula_plano__plano'
        ).order_by('data_aula', 'horario_inicio')

        # Montar dados do relatório
        aulas_data = []
        total_valor = Decimal('0.00')

        for aula in aulas:
            aluno = aula.matricula_plano.aluno
            aulas_data.append({
                'data': aula.data_aula.strftime('%d/%m/%Y'),
                'horario': f"{aula.horario_inicio.strftime('%H:%M')} - {aula.horario_fim.strftime('%H:%M')}",
                'aluno': f"{aluno.first_name} {aluno.last_name}".strip() or aluno.email,
                'plano': aula.matricula_plano.plano.nome,
                'valor_aula': float(aula.valor_aula),
                'percentual': float(aula.percentual_aplicado),
                'valor_instrutora': float(aula.valor_instrutora),
                'status': aula.get_status_display(),
            })
            total_valor += aula.valor_instrutora

        # Buscar contrato ativo
        contrato = ContratoInstrutora.objects.filter(
            instrutora=instrutora,
            estudio=estudio,
            ativo=True
        ).first()

        # Dados do estúdio
        estudio_data = {
            'nome': estudio.nome if estudio else '',
            'logo_url': request.build_absolute_uri(estudio.logo.url) if estudio and estudio.logo else None,
            'endereco': estudio.endereco if estudio else '',
        }

        return Response({
            'estudio': estudio_data,
            'instrutora': {
                'id': instrutora.id,
                'nome': f"{instrutora.first_name} {instrutora.last_name}".strip() or instrutora.email,
                'email': instrutora.email,
                'percentual': float(contrato.percentual_pagamento) if contrato else 0,
            },
            'periodo': {
                'mes': int(mes),
                'ano': int(ano),
                'mes_nome': calendar.month_name[int(mes)],
            },
            'aulas': aulas_data,
            'resumo': {
                'total_aulas': len(aulas_data),
                'total_valor': float(total_valor),
            }
        })


# ==========================================
# PAGAMENTOS DE INSTRUTORAS
# ==========================================

class PagamentoInstrutoraViewSet(viewsets.ModelViewSet):
    permission_classes = [permissions.IsAuthenticated]
    
    def get_serializer_class(self):
        if self.action == 'list':
            return PagamentoInstrutoraListagemSerializer
        return PagamentoInstrutoraSerializer
    
    def get_queryset(self):
        user = self.request.user
        
        # Estúdio vê todos os pagamentos
        if user.tipo == 'estudio':
            # Filtrar por instrutoras do estúdio
            estudio = user.estudios_donos.first()
            instrutoras_ids = estudio.instrutoras.values_list('instrutora_id', flat=True)
            return PagamentoInstrutora.objects.filter(
                instrutora_id__in=instrutoras_ids
            ).select_related('instrutora')
        
        # Instrutora vê apenas seus pagamentos
        elif user.tipo == 'instrutora':
            return PagamentoInstrutora.objects.filter(instrutora=user)
        
        return PagamentoInstrutora.objects.none()
    
    def perform_create(self, serializer):
        if self.request.user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem criar registros de pagamento")
        
        serializer.save()
    
    @action(detail=True, methods=['post'])
    def calcular(self, request, pk=None):
        """
        Recalcula o total do pagamento
        POST /api/pagamentos_instrutoras/{id}/calcular/
        """
        if request.user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem calcular pagamentos")
        
        pagamento = self.get_object()
        pagamento.calcular_total()
        
        serializer = self.get_serializer(pagamento)
        return Response(serializer.data)
    
    @action(detail=True, methods=['post'])
    def marcar_como_pago(self, request, pk=None):
        """
        Marca pagamento como pago
        POST /api/pagamentos_instrutoras/{id}/marcar_como_pago/
        Body: {"data_pagamento": "2025-12-30"}
        """
        if request.user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem marcar pagamentos")
        
        pagamento = self.get_object()
        pagamento.status = 'pago'
        pagamento.data_pagamento = request.data.get('data_pagamento', timezone.now().date())
        pagamento.save()
        
        serializer = self.get_serializer(pagamento)
        return Response(serializer.data)
    
    @action(detail=False, methods=['post'])
    def gerar_mes(self, request):
        """
        Gera pagamentos para todas as instrutoras de um mês
        POST /api/pagamentos_instrutoras/gerar_mes/
        Body: {"mes": 12, "ano": 2025}
        """
        if request.user.tipo != 'estudio':
            raise PermissionDenied("Apenas estúdios podem gerar pagamentos")
        
        mes = request.data.get('mes')
        ano = request.data.get('ano')
        
        if not mes or not ano:
            return Response(
                {'error': 'Informe mes e ano'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        estudio = request.user.estudios_donos.first()
        instrutoras = estudio.instrutoras.all().values_list('instrutora_id', flat=True)
        
        pagamentos_criados = []
        
        for instrutora_id in instrutoras:
            pagamento, created = PagamentoInstrutora.objects.get_or_create(
                instrutora_id=instrutora_id,
                mes=mes,
                ano=ano
            )
            
            pagamento.calcular_total()
            pagamentos_criados.append(pagamento)
        
        serializer = PagamentoInstrutoraListagemSerializer(
            pagamentos_criados,
            many=True,
            context={'request': request}
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


# ==========================================
# DASHBOARD FINANCEIRO
# ==========================================

class DashboardFinanceiroView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        """
        Dashboard financeiro completo
        GET /api/financeiro/dashboard/
        Query params: ?mes=12&ano=2025&instrutora_id=1
        """
        user = request.user
        mes = request.query_params.get('mes', timezone.now().month)
        ano = request.query_params.get('ano', timezone.now().year)
        instrutora_id = request.query_params.get('instrutora_id')

        try:
            mes = int(mes)
            ano = int(ano)
        except:
            mes = timezone.now().month
            ano = timezone.now().year

        # Determinar o escopo baseado no tipo de usuário
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
            if not estudio:
                return Response({'error': 'Estúdio não encontrado'}, status=404)

            # Base queryset para aulas
            aulas_qs = AulaMinistrada.objects.filter(
                matricula_plano__plano__estudio=estudio
            )

            # Base queryset para matrículas
            matriculas_qs = MatriculaPlano.objects.filter(
                plano__estudio=estudio
            )

            # Filtrar por instrutora se especificado
            if instrutora_id:
                aulas_qs = aulas_qs.filter(instrutora_id=instrutora_id)

        elif user.tipo == 'instrutora':
            aulas_qs = AulaMinistrada.objects.filter(instrutora=user)
            matriculas_qs = MatriculaPlano.objects.filter(
                aulas_ministradas__instrutora=user
            ).distinct()
            instrutora_id = user.id

        else:
            return Response({'error': 'Acesso não autorizado'}, status=403)

        # ==========================================
        # DADOS DO MÊS SELECIONADO
        # ==========================================
        aulas_mes = aulas_qs.filter(
            data_aula__year=ano,
            data_aula__month=mes,
            aula_dada=True
        )

        # Total de aulas dadas no mês
        total_aulas_mes = aulas_mes.count()

        # Valor total das aulas (entrada do estúdio)
        valor_total_aulas = aulas_mes.aggregate(
            total=Sum('valor_aula')
        )['total'] or Decimal('0.00')

        # Valor a pagar para instrutoras
        valor_instrutoras = aulas_mes.aggregate(
            total=Sum('valor_instrutora')
        )['total'] or Decimal('0.00')

        # Lucro do estúdio (entrada - pagamento instrutoras)
        lucro_estudio = valor_total_aulas - valor_instrutoras

        # ==========================================
        # DADOS POR STATUS
        # ==========================================
        aulas_por_status = aulas_qs.filter(
            data_aula__year=ano,
            data_aula__month=mes
        ).values('status').annotate(
            quantidade=Count('id'),
            valor_total=Sum('valor_aula'),
            valor_instrutora=Sum('valor_instrutora')
        )

        # Mapeamento de status do banco para chaves do frontend
        status_data = {
            'finalizadas': {'quantidade': 0, 'valor': Decimal('0.00')},
            'nao_compareceu': {'quantidade': 0, 'valor': Decimal('0.00')},
            'ausencia_justificada': {'quantidade': 0, 'valor': Decimal('0.00')},
            'ausencia_profissional': {'quantidade': 0, 'valor': Decimal('0.00')},
            'aguardando': {'quantidade': 0, 'valor': Decimal('0.00')},
        }

        # Mapeamento do status do banco para a chave do frontend
        status_mapping = {
            'finalizada': 'finalizadas',
            'nao_compareceu': 'nao_compareceu',
            'ausencia_justificada': 'ausencia_justificada',
            'ausencia_profissional': 'ausencia_profissional',
            'aguardando': 'aguardando',
        }

        for item in aulas_por_status:
            status_db = item['status']
            status_key = status_mapping.get(status_db, status_db)
            if status_key in status_data:
                status_data[status_key] = {
                    'quantidade': item['quantidade'],
                    'valor': item['valor_total'] or Decimal('0.00')
                }

        # ==========================================
        # MATRÍCULAS DO MÊS (ENTRADAS REAIS)
        # ==========================================
        matriculas_mes = matriculas_qs.filter(
            criado_em__year=ano,
            criado_em__month=mes
        )

        total_matriculas_mes = matriculas_mes.count()
        valor_matriculas_mes = matriculas_mes.aggregate(
            total=Sum('valor_pago')
        )['total'] or Decimal('0.00')

        # ENTRADAS = Valor das matrículas feitas no mês
        valor_entradas_mes = valor_matriculas_mes

        # LUCRO = Entradas das matrículas - Pagamento das instrutoras
        lucro_real = valor_entradas_mes - valor_instrutoras

        # ==========================================
        # DADOS DO ANO (corrigido para calcular corretamente)
        # ==========================================
        aulas_ano = aulas_qs.filter(
            data_aula__year=ano,
            aula_dada=True
        )

        total_aulas_ano = aulas_ano.count()

        # Calcular valor total das aulas dadas no ano
        valor_total_ano = aulas_ano.aggregate(
            total=Sum('valor_aula')
        )['total'] or Decimal('0.00')

        # Calcular valor a pagar para instrutoras no ano
        valor_instrutoras_ano = aulas_ano.aggregate(
            total=Sum('valor_instrutora')
        )['total'] or Decimal('0.00')

        # Calcular valor das matriculas do ano (entradas reais)
        matriculas_ano = matriculas_qs.filter(
            criado_em__year=ano
        )
        valor_matriculas_ano = matriculas_ano.aggregate(
            total=Sum('valor_pago')
        )['total'] or Decimal('0.00')

        # ==========================================
        # GRÁFICO - ENTRADAS POR MÊS (últimos 6 meses)
        # ==========================================
        hoje = timezone.now().date()
        seis_meses_atras = hoje - timedelta(days=180)

        entradas_por_mes = aulas_qs.filter(
            data_aula__gte=seis_meses_atras,
            aula_dada=True
        ).annotate(
            mes_ano=TruncMonth('data_aula')
        ).values('mes_ano').annotate(
            total_aulas=Count('id'),
            valor_total=Sum('valor_aula'),
            valor_instrutora=Sum('valor_instrutora')
        ).order_by('mes_ano')

        grafico_mensal = []
        for item in entradas_por_mes:
            grafico_mensal.append({
                'mes': item['mes_ano'].strftime('%m/%Y') if item['mes_ano'] else '',
                'mes_nome': item['mes_ano'].strftime('%b') if item['mes_ano'] else '',
                'total_aulas': item['total_aulas'],
                'valor_total': float(item['valor_total'] or 0),
                'valor_instrutora': float(item['valor_instrutora'] or 0),
                'lucro': float((item['valor_total'] or 0) - (item['valor_instrutora'] or 0))
            })

        # ==========================================
        # DADOS POR DIA DO MÊS (para gráfico de linha)
        # ==========================================
        entradas_por_dia = aulas_qs.filter(
            data_aula__year=ano,
            data_aula__month=mes,
            aula_dada=True
        ).annotate(
            dia=TruncDay('data_aula')
        ).values('dia').annotate(
            total_aulas=Count('id'),
            valor_total=Sum('valor_aula')
        ).order_by('dia')

        grafico_diario = []
        for item in entradas_por_dia:
            grafico_diario.append({
                'dia': item['dia'].strftime('%d') if item['dia'] else '',
                'data': item['dia'].strftime('%Y-%m-%d') if item['dia'] else '',
                'total_aulas': item['total_aulas'],
                'valor': float(item['valor_total'] or 0)
            })

        # ==========================================
        # DADOS POR INSTRUTORA (se for estúdio)
        # ==========================================
        dados_instrutoras = []
        if user.tipo == 'estudio':
            instrutoras = estudio.instrutoras.select_related('instrutora').all()

            for vinculo in instrutoras:
                inst = vinculo.instrutora
                aulas_inst = aulas_qs.filter(
                    instrutora=inst,
                    data_aula__year=ano,
                    data_aula__month=mes,
                    aula_dada=True
                )

                total = aulas_inst.count()
                valor = aulas_inst.aggregate(Sum('valor_instrutora'))['valor_instrutora__sum'] or Decimal('0.00')

                # Buscar contrato ativo
                contrato = ContratoInstrutora.objects.filter(
                    instrutora=inst,
                    estudio=estudio,
                    ativo=True
                ).first()

                dados_instrutoras.append({
                    'id': inst.id,
                    'nome': f"{inst.first_name} {inst.last_name}".strip() or inst.email,
                    'email': inst.email,
                    'foto_url': request.build_absolute_uri(inst.foto_perfil.url) if inst.foto_perfil else None,
                    'total_aulas': total,
                    'valor_a_receber': float(valor),
                    'percentual': float(contrato.percentual_pagamento) if contrato else 0,
                    'contrato_id': contrato.id if contrato else None,
                })

        # ==========================================
        # GRÁFICO PIZZA - DISTRIBUIÇÃO (usando lucro real)
        # ==========================================
        grafico_pizza = [
            {
                'label': 'Lucro Estúdio',
                'valor': float(lucro_real),  # Lucro real baseado nas entradas
                'cor': '#34c759'
            },
            {
                'label': 'Pagamento Instrutoras',
                'valor': float(valor_instrutoras),
                'cor': '#af52de'
            }
        ]

        return Response({
            'periodo': {
                'mes': mes,
                'ano': ano,
                'mes_nome': calendar.month_name[mes],
            },
            'resumo_mes': {
                'total_aulas': total_aulas_mes,
                'valor_entradas': float(valor_entradas_mes),  # Matrículas do mês
                'valor_instrutoras': float(valor_instrutoras),  # % das aulas dadas
                'lucro_estudio': float(lucro_real),  # Entradas - Instrutoras
                'total_matriculas': total_matriculas_mes,
                'valor_matriculas': float(valor_matriculas_mes),
                'valor_aulas_dadas': float(valor_total_aulas),  # Para referência
            },
            'resumo_ano': {
                'total_aulas': total_aulas_ano,
                'valor_entradas': float(valor_matriculas_ano),  # Entradas reais das matriculas
                'valor_aulas_dadas': float(valor_total_ano),  # Valor base das aulas
                'valor_instrutoras': float(valor_instrutoras_ano),
                'lucro_estudio': float(valor_matriculas_ano - valor_instrutoras_ano),  # Lucro real
            },
            'status_aulas': {
                'finalizadas': status_data['finalizadas'],
                'nao_compareceu': status_data['nao_compareceu'],
                'ausencia_justificada': status_data['ausencia_justificada'],
                'ausencia_profissional': status_data['ausencia_profissional'],
                'aguardando': status_data['aguardando'],
            },
            'graficos': {
                'pizza': grafico_pizza,
                'mensal': grafico_mensal,
                'diario': grafico_diario,
            },
            'instrutoras': dados_instrutoras,
        })


class ResumoInstrutora(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, instrutora_id=None):
        """
        Resumo financeiro de uma instrutora específica
        GET /api/financeiro/instrutora/{id}/
        """
        user = request.user

        if user.tipo == 'instrutora':
            instrutora_id = user.id
        elif user.tipo != 'estudio':
            return Response({'error': 'Acesso não autorizado'}, status=403)

        mes = request.query_params.get('mes', timezone.now().month)
        ano = request.query_params.get('ano', timezone.now().year)

        try:
            instrutora = Usuario.objects.get(id=instrutora_id, tipo='instrutora')
        except Usuario.DoesNotExist:
            return Response({'error': 'Instrutora não encontrada'}, status=404)

        # Aulas do mês
        aulas = AulaMinistrada.objects.filter(
            instrutora=instrutora,
            data_aula__year=ano,
            data_aula__month=mes
        )

        aulas_finalizadas = aulas.filter(status='finalizada')
        aulas_nao_compareceu = aulas.filter(status='nao_compareceu')
        aulas_dadas = aulas.filter(aula_dada=True)

        total_aulas = aulas_dadas.count()
        valor_total = aulas_dadas.aggregate(Sum('valor_instrutora'))['valor_instrutora__sum'] or Decimal('0.00')

        # Aulas por dia
        aulas_por_dia = aulas_dadas.annotate(
            dia=TruncDay('data_aula')
        ).values('dia').annotate(
            quantidade=Count('id'),
            valor=Sum('valor_instrutora')
        ).order_by('dia')

        historico = []
        for item in aulas_por_dia:
            historico.append({
                'data': item['dia'].strftime('%Y-%m-%d'),
                'dia': item['dia'].strftime('%d/%m'),
                'quantidade': item['quantidade'],
                'valor': float(item['valor'] or 0)
            })

        # Buscar contrato
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
        else:
            vinculo = instrutora.estudios.first()
            estudio = vinculo.estudio if vinculo else None

        contrato = None
        if estudio:
            contrato = ContratoInstrutora.objects.filter(
                instrutora=instrutora,
                estudio=estudio,
                ativo=True
            ).first()

        return Response({
            'instrutora': {
                'id': instrutora.id,
                'nome': f"{instrutora.first_name} {instrutora.last_name}".strip() or instrutora.email,
                'email': instrutora.email,
                'foto_url': request.build_absolute_uri(instrutora.foto_perfil.url) if instrutora.foto_perfil else None,
            },
            'periodo': {
                'mes': int(mes),
                'ano': int(ano),
            },
            'resumo': {
                'total_aulas': total_aulas,
                'aulas_finalizadas': aulas_finalizadas.count(),
                'aulas_nao_compareceu': aulas_nao_compareceu.count(),
                'valor_a_receber': float(valor_total),
            },
            'contrato': {
                'id': contrato.id if contrato else None,
                'percentual': float(contrato.percentual_pagamento) if contrato else 0,
                'data_inicio': contrato.data_inicio if contrato else None,
            } if contrato else None,
            'historico': historico,
        })


# ==========================================
# RELATÓRIO MENSAL POR INSTRUTORA
# ==========================================

class RelatorioMensalInstrutora(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, instrutora_id=None):
        """
        Gera relatório detalhado mensal de uma instrutora
        GET /api/financeiro/relatorio-mensal/{instrutora_id}/?mes=1&ano=2026
        """
        user = request.user
        mes = request.query_params.get('mes', timezone.now().month)
        ano = request.query_params.get('ano', timezone.now().year)

        try:
            mes = int(mes)
            ano = int(ano)
        except:
            mes = timezone.now().month
            ano = timezone.now().year

        # Determinar instrutora
        if user.tipo == 'instrutora':
            instrutora_id = user.id
        elif user.tipo != 'estudio':
            return Response({'error': 'Acesso não autorizado'}, status=403)

        try:
            instrutora = Usuario.objects.get(id=instrutora_id, tipo='instrutora')
        except Usuario.DoesNotExist:
            return Response({'error': 'Instrutora não encontrada'}, status=404)

        # Buscar contrato ativo
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
        else:
            vinculo = instrutora.estudios.first()
            estudio = vinculo.estudio if vinculo else None

        contrato = None
        percentual = Decimal('0.00')
        if estudio:
            contrato = ContratoInstrutora.objects.filter(
                instrutora=instrutora,
                estudio=estudio,
                ativo=True
            ).first()
            if contrato:
                percentual = contrato.percentual_pagamento

        # Buscar todas as aulas do mês ordenadas por data
        aulas = AulaMinistrada.objects.filter(
            instrutora=instrutora,
            data_aula__year=ano,
            data_aula__month=mes,
            aula_dada=True
        ).select_related(
            'matricula_plano__aluno',
            'matricula_plano__plano'
        ).order_by('data_aula', 'horario_inicio')

        # Agrupar aulas por dia
        aulas_por_dia = {}
        total_valor_aulas = Decimal('0.00')
        total_valor_instrutora = Decimal('0.00')

        for aula in aulas:
            data_str = aula.data_aula.strftime('%Y-%m-%d')
            if data_str not in aulas_por_dia:
                aulas_por_dia[data_str] = {
                    'data': data_str,
                    'data_formatada': aula.data_aula.strftime('%d/%m/%Y'),
                    'dia_semana': ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'][aula.data_aula.weekday()],
                    'aulas': [],
                    'total_aulas': 0,
                    'total_valor': Decimal('0.00'),
                    'total_instrutora': Decimal('0.00'),
                }

            aluno = aula.matricula_plano.aluno
            plano = aula.matricula_plano.plano

            aulas_por_dia[data_str]['aulas'].append({
                'id': aula.id,
                'horario': f"{aula.horario_inicio.strftime('%H:%M')} - {aula.horario_fim.strftime('%H:%M')}",
                'aluno': f"{aluno.first_name} {aluno.last_name}".strip() or aluno.email,
                'plano': plano.nome,
                'valor_base_aula': float(aula.valor_base_aula_plano),
                'percentual': float(aula.percentual_aplicado),
                'valor_instrutora': float(aula.valor_instrutora),
                'status': aula.get_status_display(),
            })

            aulas_por_dia[data_str]['total_aulas'] += 1
            aulas_por_dia[data_str]['total_valor'] += aula.valor_base_aula_plano
            aulas_por_dia[data_str]['total_instrutora'] += aula.valor_instrutora

            total_valor_aulas += aula.valor_base_aula_plano
            total_valor_instrutora += aula.valor_instrutora

        # Converter para lista ordenada
        dias_ordenados = sorted(aulas_por_dia.values(), key=lambda x: x['data'])

        # Converter Decimal para float nos totais de cada dia
        for dia in dias_ordenados:
            dia['total_valor'] = float(dia['total_valor'])
            dia['total_instrutora'] = float(dia['total_instrutora'])

        # Meses para o nome
        meses_nomes = ['', 'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
                       'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

        return Response({
            'relatorio': {
                'titulo': f"Relatório de Aulas - {meses_nomes[mes]} de {ano}",
                'periodo': f"{meses_nomes[mes]} de {ano}",
                'mes': mes,
                'ano': ano,
                'gerado_em': timezone.now().strftime('%d/%m/%Y %H:%M'),
            },
            'instrutora': {
                'id': instrutora.id,
                'nome': f"{instrutora.first_name} {instrutora.last_name}".strip() or instrutora.email,
                'email': instrutora.email,
                'percentual_contrato': float(percentual),
            },
            'resumo': {
                'total_dias_trabalhados': len(dias_ordenados),
                'total_aulas': aulas.count(),
                'valor_total_aulas': float(total_valor_aulas),
                'percentual_aplicado': float(percentual),
                'valor_a_receber': float(total_valor_instrutora),
            },
            'detalhamento': dias_ordenados,
        })


# ==========================================
# ANIVERSARIANTES E ANIVERSÁRIOS DE MATRÍCULA
# ==========================================

class AniversariosView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        """
        Retorna aniversariantes do dia e aniversários de matrícula
        GET /api/aniversarios/
        """
        user = request.user
        hoje = timezone.now().date()
        dia_hoje = hoje.day
        mes_hoje = hoje.month

        # Determinar o estúdio baseado no tipo de usuário
        estudio = None
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
        elif user.tipo == 'instrutora':
            vinculo = user.estudios.first()
            estudio = vinculo.estudio if vinculo else None
        elif user.tipo == 'aluno':
            estudio = user.estudio

        if not estudio:
            return Response({
                'aniversariantes': [],
                'aniversarios_matricula': []
            })

        # ==========================================
        # ANIVERSARIANTES DO DIA (data_nascimento)
        # Inclui: alunos do estúdio + instrutoras vinculadas + owner do estúdio
        # ==========================================
        from django.db.models import Q

        # IDs das instrutoras vinculadas ao estúdio
        instrutoras_ids = estudio.instrutoras.values_list('instrutora_id', flat=True)

        aniversariantes_qs = Usuario.objects.filter(
            Q(tipo='aluno', estudio=estudio) |  # Alunos do estúdio
            Q(id__in=instrutoras_ids) |  # Instrutoras vinculadas
            Q(id=estudio.owner_id)  # Owner do estúdio
        ).filter(
            data_nascimento__day=dia_hoje,
            data_nascimento__month=mes_hoje
        ).distinct()

        aniversariantes = []
        for usuario in aniversariantes_qs:
            # Calcular idade
            data_nasc = usuario.data_nascimento
            idade = hoje.year - data_nasc.year
            # Ajustar se ainda não fez aniversário este ano
            if (hoje.month, hoje.day) < (data_nasc.month, data_nasc.day):
                idade -= 1

            aniversariantes.append({
                'id': usuario.id,
                'nome': f"{usuario.first_name} {usuario.last_name}".strip() or usuario.email.split('@')[0],
                'email': usuario.email,
                'tipo': usuario.tipo,
                'foto_url': request.build_absolute_uri(usuario.foto_perfil.url) if usuario.foto_perfil else None,
                'idade': idade,
                'data_nascimento': data_nasc.strftime('%d/%m/%Y'),
            })

        # ==========================================
        # ANIVERSÁRIOS DE MATRÍCULA (criado_em)
        # ==========================================
        # Buscar matrículas ativas criadas no mesmo dia/mês (mas anos anteriores)
        matriculas_aniversario = MatriculaPlano.objects.filter(
            plano__estudio=estudio,
            status='ativo',
            criado_em__day=dia_hoje,
            criado_em__month=mes_hoje
        ).exclude(
            criado_em__year=hoje.year  # Excluir matrículas feitas hoje (não é aniversário)
        ).select_related('aluno', 'plano')

        aniversarios_matricula = []
        for matricula in matriculas_aniversario:
            aluno = matricula.aluno
            data_matricula = matricula.criado_em.date()
            anos_de_estudio = hoje.year - data_matricula.year

            aniversarios_matricula.append({
                'id': matricula.id,
                'aluno_id': aluno.id,
                'nome': f"{aluno.first_name} {aluno.last_name}".strip() or aluno.email.split('@')[0],
                'email': aluno.email,
                'foto_url': request.build_absolute_uri(aluno.foto_perfil.url) if aluno.foto_perfil else None,
                'anos': anos_de_estudio,
                'data_matricula': data_matricula.strftime('%d/%m/%Y'),
                'plano': matricula.plano.nome,
            })

        return Response({
            'data_hoje': hoje.strftime('%d/%m/%Y'),
            'aniversariantes': aniversariantes,
            'aniversarios_matricula': aniversarios_matricula,
        })


# ==========================================
# ESTATÍSTICAS DE ATENDIMENTOS (HOME)
# ==========================================

class EstatisticasAtendimentosView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        """
        Retorna estatísticas de atendimentos (aulas finalizadas)
        - Estúdio: todas as aulas do estúdio
        - Instrutora: apenas suas aulas
        - Aluno: apenas suas aulas
        GET /api/estatisticas-atendimentos/
        """
        user = request.user
        hoje = timezone.now().date()

        # Últimos 7 dias (incluindo hoje)
        inicio_7_dias = hoje - timedelta(days=6)

        # Últimos 30 dias (incluindo hoje)
        inicio_30_dias = hoje - timedelta(days=29)

        # Base queryset dependendo do tipo de usuário
        if user.tipo == 'estudio':
            estudio = user.estudios_donos.first()
            if not estudio:
                return Response({
                    'hoje': 0,
                    'semana': 0,
                    'mes': 0,
                    'label': 'Atendimentos'
                })

            # Todas as aulas finalizadas do estúdio
            base_qs = AulaMinistrada.objects.filter(
                matricula_plano__plano__estudio=estudio,
                status='finalizada'
            )
            label = 'Atendimentos'

        elif user.tipo == 'instrutora':
            # Apenas aulas da instrutora
            base_qs = AulaMinistrada.objects.filter(
                instrutora=user,
                status='finalizada'
            )
            label = 'Minhas Aulas'

        elif user.tipo == 'aluno':
            # Apenas aulas do aluno
            base_qs = AulaMinistrada.objects.filter(
                matricula_plano__aluno=user,
                status='finalizada'
            )
            label = 'Minhas Aulas'

        else:
            return Response({
                'hoje': 0,
                'semana': 0,
                'mes': 0,
                'label': 'Atendimentos'
            })

        # Contar aulas
        aulas_hoje = base_qs.filter(data_aula=hoje).count()
        aulas_7_dias = base_qs.filter(data_aula__gte=inicio_7_dias, data_aula__lte=hoje).count()
        aulas_30_dias = base_qs.filter(data_aula__gte=inicio_30_dias, data_aula__lte=hoje).count()

        return Response({
            'hoje': aulas_hoje,
            'semana': aulas_7_dias,  # Últimos 7 dias
            'mes': aulas_30_dias,    # Últimos 30 dias
            'label': label,
            'periodo': {
                'hoje': hoje.strftime('%d/%m/%Y'),
                'inicio_7_dias': inicio_7_dias.strftime('%d/%m/%Y'),
                'inicio_30_dias': inicio_30_dias.strftime('%d/%m/%Y'),
            }
        })