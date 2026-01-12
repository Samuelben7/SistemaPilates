# 🔍 Diagnóstico de Problemas de Rede - React Native + Docker

## ✅ Configurações Verificadas (Todas corretas!)

### Frontend (React Native):
- ✅ Endpoints com barras corretas: `/alunos/`
- ✅ Base URL sem barra final: `http://192.168.1.114:8000/api`
- ✅ Sintaxe corrigida no `config/api.js` (faltava vírgula)

### Backend (Django + Docker):
- ✅ `CORS_ALLOW_ALL_ORIGINS = True`
- ✅ `ALLOWED_HOSTS = ['*']`
- ✅ Porta 8000 exposta no docker-compose
- ✅ Network configurada como bridge

---

## 🎯 Identificando o Problema

### Teste 1: Docker está rodando?

```bash
cd /home/samuel-benjamim/Pilates/studio_backend
docker-compose ps
```

**Resultado esperado:**
```
NAME                   STATUS
pilates_web            Up
pilates_redis          Up
pilates_celery_worker  Up
pilates_celery_beat    Up
pilates_flower         Up
```

Se aparecer **"Exited"** ou **erro**, o Docker não está rodando corretamente.

---

### Teste 2: Backend está acessível?

**No computador onde o Docker está rodando:**

```bash
# Testar se o backend responde
curl http://localhost:8000/api/
```

**OU abrir no navegador:**
```
http://localhost:8000/api/
http://192.168.1.114:8000/api/
```

**Resultado esperado:** Deve retornar JSON ou página da API REST do Django.

---

### Teste 3: Qual é o IP correto da sua máquina?

**Linux:**
```bash
hostname -I | awk '{print $1}'
```

**Windows:**
```cmd
ipconfig
```

**Procure por:** `192.168.x.x` (não use 127.0.0.1 ou localhost!)

---

## 🚨 PROBLEMA MAIS COMUM: IP Errado!

### Cenário 1: Expo Go no Celular Físico

Se você está usando Expo Go em um **celular físico** (não emulador), você DEVE usar o **IP da sua máquina na rede local**.

**❌ ERRADO:**
```javascript
baseURL: 'http://localhost:8000/api'  // Não funciona no celular!
baseURL: 'http://127.0.0.1:8000/api'  // Não funciona no celular!
```

**✅ CORRETO:**
```javascript
baseURL: 'http://192.168.1.114:8000/api'  // IP da máquina na rede local
```

**Como descobrir seu IP:**
```bash
# No terminal do computador onde o Docker está rodando
ip addr show | grep "inet 192"
# OU
hostname -I
```

---

### Cenário 2: IP da Máquina Mudou

Se você conectou em outra rede WiFi, seu IP pode ter mudado de `192.168.1.114` para outro.

**Solução:**
1. Descubra o novo IP:
   ```bash
   hostname -I
   ```

2. Atualize o `config/api.js`:
   ```javascript
   baseURL: 'http://SEU_NOVO_IP:8000/api',
   ```

---

### Cenário 3: Emulador Android

Se usar o **Android Emulator**, use o IP especial:

```javascript
// No config/api.js, mude para:
const CURRENT_ENVIRONMENT = 'emulator';

// Isso vai usar automaticamente:
baseURL: 'http://10.0.2.2:8000/api'  // IP especial do emulador
```

---

## 🔧 Solução Passo a Passo

### 1. Verificar se Docker está rodando

```bash
cd /home/samuel-benjamim/Pilates/studio_backend

# Parar tudo
docker-compose down

# Subir novamente
docker-compose up -d

# Ver logs
docker-compose logs -f web
```

**Aguarde ver:**
```
pilates_web | Starting development server at http://0.0.0.0:8000/
```

---

### 2. Descobrir o IP correto

```bash
# Descobrir o IP da sua máquina
hostname -I | awk '{print $1}'
```

**Exemplo de saída:**
```
192.168.1.114
```

---

### 3. Testar a conexão no navegador

**Abra no navegador do seu computador:**
```
http://192.168.1.114:8000/api/
```

Se funcionar aqui mas não no celular:
- ✅ Backend está OK
- ❌ Problema está no celular/app

---

### 4. Atualizar o Frontend

**Edite:** `Studio_frontend/SeuPilates/config/api.js`

```javascript
const ENVIRONMENTS = {
  development: {
    baseURL: 'http://192.168.1.XXX:8000/api',  // ← MUDE PARA SEU IP CORRETO
    timeout: 30000,
  },
  // ...
};
```

---

### 5. Recarregar o Expo

No terminal do Expo:
```bash
# Pressione 'r' para reload
# OU
# Feche e abra o app novamente
```

---

## 🐛 Logs Úteis para Debug

### Ver logs do Django:
```bash
docker-compose logs -f web
```

### Ver logs do Celery:
```bash
docker-compose logs -f celery_worker
```

### Ver logs do Redis:
```bash
docker-compose logs -f redis
```

### Ver todos os logs:
```bash
docker-compose logs -f
```

---

## ✅ Checklist Final

- [ ] Docker está rodando (`docker-compose ps`)
- [ ] Backend responde em `http://localhost:8000/api/`
- [ ] Descobri o IP correto da minha máquina
- [ ] Atualizei o `config/api.js` com o IP correto
- [ ] Celular e computador estão na **MESMA REDE WiFi**
- [ ] Recarreguei o app Expo (pressionei 'r')
- [ ] Vi no console do Expo a mensagem de log da API configuration

---

## 📱 Console do React Native

Quando o app carregar, você deve ver no console:

```
========================================
📡 API Configuration
========================================
Environment: development
Base URL: http://192.168.1.114:8000/api
Timeout: 30000 ms
========================================
```

Se não aparecer isso, o arquivo `config/api.js` tem erro de sintaxe.

---

## 🆘 Ainda não funciona?

### Execute este teste:

```bash
# No computador onde o Docker está
cd /home/samuel-benjamim/Pilates/studio_backend
docker-compose exec web python manage.py shell

# No shell do Django, digite:
from django.conf import settings
print("ALLOWED_HOSTS:", settings.ALLOWED_HOSTS)
print("CORS_ALLOW_ALL:", settings.CORS_ALLOW_ALL_ORIGINS)
```

**Deve mostrar:**
```
ALLOWED_HOSTS: ['*']
CORS_ALLOW_ALL: True
```

---

## 💡 Dica Final

Para evitar ter que mudar o IP toda hora, você pode usar **ngrok** ou **localtunnel** para expor o backend:

```bash
# Instalar ngrok
npm install -g ngrok

# Expor porta 8000
ngrok http 8000
```

Vai gerar uma URL tipo: `https://abc123.ngrok.io`

Aí no `config/api.js`:
```javascript
baseURL: 'https://abc123.ngrok.io/api',
```

Isso funciona de qualquer rede WiFi! 🚀
