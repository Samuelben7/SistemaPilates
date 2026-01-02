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
from django.db.models import Sum, Count, Q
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

class ActivateView(APIView):
    def get(self, request, uid, token):
        try:
            user_id = urlsafe_base64_decode(uid).decode('utf-8')
            user = Usuario.objects.get(pk=user_id)
        except (TypeError, ValueError, OverflowError, Usuario.DoesNotExist):
            user = None

        if user and default_token_generator.check_token(user, token):
            user.is_active = True
            user.save()
            return Response({"message": "Conta ativada com sucesso!"}, status=200)
        else:
            return Response({"error": "Token inválido ou expirado"}, status=400)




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
                
                aula = AulaMinistrada.objects.create(
                    matricula_plano=matricula,
                    instrutora=request.user,
                    atribuicao_id=atribuicao_id,
                    data_aula=data_aula,
                    horario_inicio=horario_inicio,
                    horario_fim=horario_fim,
                    presente=presente
                )
                aulas_criadas.append(aula)
            
            except Exception as e:
                continue
        
        serializer = AulaMinistradaSerializer(aulas_criadas, many=True, context={'request': request})
        return Response(serializer.data, status=status.HTTP_201_CREATED)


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