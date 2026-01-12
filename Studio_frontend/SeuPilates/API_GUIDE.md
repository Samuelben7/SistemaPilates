# 📡 Guia de Uso da API - Seu Pilates Frontend

Sistema centralizado de API para React Native com melhor organização, manutenibilidade e escalabilidade.

---

## 🎯 **Por que Refatoramos?**

### ❌ **ANTES (Ruim):**
```javascript
// Em cada tela, URL hardcoded diferente
const response = await fetch('http://192.168.1.114:8000/api/alunos/', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
  body: JSON.stringify(data),
});
```

**Problemas:**
- ❌ IP repetido em 20+ arquivos
- ❌ Mudar servidor = alterar 20+ arquivos
- ❌ Código duplicado everywhere
- ❌ Difícil manutenção
- ❌ Esquece de adicionar token em algum lugar

### ✅ **DEPOIS (Bom):**
```javascript
// Import do serviço
import { createResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

// Uma linha!
const result = await createResource(API_ENDPOINTS.ALUNOS.BASE, aluno);
```

**Vantagens:**
- ✅ **IP em um único lugar** (`config/api.js`)
- ✅ Mudar servidor = alterar 1 arquivo
- ✅ Código limpo e reutilizável
- ✅ Fácil manutenção
- ✅ Token gerenciado automaticamente

---

## 📁 **Estrutura de Arquivos**

```
SeuPilates/
├── config/
│   └── api.js                  # ⭐ Configuração centralizada (IP, endpoints)
├── services/
│   └── apiService.js           # ⭐ Funções helper (GET, POST, PUT, DELETE)
└── screens/
    ├── LoginScreen.js          # ✅ Refatorado
    └── OutrasTelas.js          # 🔄 A refatorar
```

---

## ⚙️ **1. Configuração (`config/api.js`)**

### **Como mudar o ambiente:**

```javascript
// Abra: config/api.js

// Linha 43 - MUDE AQUI para trocar de ambiente
const CURRENT_ENVIRONMENT = 'development'; // ⬅️ MUDE AQUI!

// Opções disponíveis:
// 'development'  → Seu IP local (192.168.1.114)
// 'production'   → Servidor de produção
// 'docker'       → Docker local (localhost)
// 'emulator'     → Android Emulator (10.0.2.2)
```

### **Como adicionar novos endpoints:**

```javascript
// No arquivo config/api.js

export const API_ENDPOINTS = {
  // ... endpoints existentes ...

  // ✨ Adicione seus novos endpoints aqui:
  MEU_NOVO_RECURSO: {
    BASE: '/meu-recurso/',
    DETAIL: (id) => `/meu-recurso/${id}/`,
    CUSTOM_ACTION: (id, action) => `/meu-recurso/${id}/${action}/`,
  },
};
```

---

## 🛠️ **2. Serviço de API (`services/apiService.js`)**

### **Funções Disponíveis:**

| Função | Método HTTP | Uso |
|--------|-------------|-----|
| `fetchList()` | GET | Listar recursos |
| `fetchDetail()` | GET | Buscar um recurso |
| `createResource()` | POST | Criar recurso |
| `updateResource()` | PUT | Atualizar completo |
| `patchResource()` | PATCH | Atualizar parcial |
| `deleteResource()` | DELETE | Deletar recurso |
| `login()` | POST | Login especial |
| `logout()` | - | Logout |

---

## 💡 **3. Exemplos Práticos**

### **3.1. Login (já refatorado)**

```javascript
import { login } from '../services/apiService';

const handleLogin = async () => {
  const result = await login(email, password);

  if (result.success) {
    // Sucesso! result.data contém os dados
    console.log('Usuário:', result.data.user);
  } else {
    // Erro! result.error contém a mensagem
    Alert.alert('Erro', result.error);
  }
};
```

### **3.2. Listar Alunos**

```javascript
import { fetchList } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const carregarAlunos = async () => {
  const result = await fetchList(API_ENDPOINTS.ALUNOS.BASE);

  if (result.success) {
    setAlunos(result.data);
  } else {
    Alert.alert('Erro', result.error);
  }
};
```

### **3.3. Criar Aluno**

```javascript
import { createResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const criarAluno = async () => {
  const novoAluno = {
    email: 'aluno@teste.com',
    first_name: 'João',
    last_name: 'Silva',
    cpf_cnpj: '123.456.789-00',
    tipo: 'aluno',
  };

  const result = await createResource(API_ENDPOINTS.ALUNOS.BASE, novoAluno);

  if (result.success) {
    Alert.alert('Sucesso', 'Aluno criado!');
    navigation.goBack();
  } else {
    Alert.alert('Erro', result.error);
  }
};
```

### **3.4. Atualizar Aluno**

```javascript
import { updateResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const atualizarAluno = async (alunoId) => {
  const dadosAtualizados = {
    first_name: 'João Pedro',
    last_name: 'Silva Santos',
  };

  const endpoint = API_ENDPOINTS.ALUNOS.DETAIL(alunoId);
  const result = await updateResource(endpoint, dadosAtualizados);

  if (result.success) {
    Alert.alert('Sucesso', 'Aluno atualizado!');
  } else {
    Alert.alert('Erro', result.error);
  }
};
```

### **3.5. Deletar Aluno**

```javascript
import { deleteResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const deletarAluno = async (alunoId) => {
  Alert.alert(
    'Confirmar',
    'Deseja realmente excluir este aluno?',
    [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const endpoint = API_ENDPOINTS.ALUNOS.DETAIL(alunoId);
          const result = await deleteResource(endpoint);

          if (result.success) {
            Alert.alert('Sucesso', 'Aluno excluído!');
            carregarAlunos(); // Recarregar lista
          } else {
            Alert.alert('Erro', result.error);
          }
        },
      },
    ]
  );
};
```

### **3.6. Upload de Imagem (FormData)**

```javascript
import { createResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const uploadFotoPerfil = async (userId, imageUri) => {
  const formData = new FormData();
  formData.append('foto_perfil', {
    uri: imageUri,
    type: 'image/jpeg',
    name: 'foto.jpg',
  });
  formData.append('first_name', 'João');
  formData.append('last_name', 'Silva');

  const endpoint = API_ENDPOINTS.USUARIOS.DETAIL(userId);
  const result = await updateResource(endpoint, formData, true); // ✨ true = isFormData

  if (result.success) {
    Alert.alert('Sucesso', 'Foto atualizada!');
  } else {
    Alert.alert('Erro', result.error);
  }
};
```

### **3.7. Query Params (Filtros)**

```javascript
import { fetchList } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';

const buscarAlunosPorTipo = async () => {
  const params = {
    tipo: 'aluno',
    estudio: estudioId,
  };

  const result = await fetchList(API_ENDPOINTS.USUARIOS.BASE, params);

  if (result.success) {
    setAlunos(result.data);
  }
};
```

---

## 🔄 **4. Como Refatorar Suas Telas**

### **Passo a Passo:**

#### **1. Adicionar imports:**

```javascript
// No topo do arquivo
import { fetchList, createResource, updateResource, deleteResource } from '../services/apiService';
import { API_ENDPOINTS } from '../config/api';
```

#### **2. Substituir fetch por função helper:**

**ANTES:**
```javascript
const response = await fetch('http://192.168.1.114:8000/api/alunos/', {
  method: 'GET',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`,
  },
});
const data = await response.json();
```

**DEPOIS:**
```javascript
const result = await fetchList(API_ENDPOINTS.ALUNOS.BASE);

if (result.success) {
  const data = result.data;
  // usar data...
} else {
  Alert.alert('Erro', result.error);
}
```

#### **3. Remover gerenciamento manual de token:**

O token é gerenciado automaticamente pelo `apiService.js`! Não precisa mais fazer:
```javascript
const token = await AsyncStorage.getItem('@accessToken'); // ❌ Não precisa mais!
```

---

## 📝 **5. Checklist de Refatoração**

Para cada tela:

- [ ] Importar funções do `apiService`
- [ ] Importar endpoints do `config/api`
- [ ] Substituir `fetch()` por função helper apropriada
- [ ] Remover `const token = await AsyncStorage.getItem(...)`
- [ ] Trocar verificação `if (response.ok)` por `if (result.success)`
- [ ] Usar `result.error` para mensagens de erro
- [ ] Testar a tela

---

## 🚀 **6. Lista de Telas para Refatorar**

| Tela | Status | Prioridade |
|------|--------|------------|
| ✅ LoginScreen.js | Refatorado | Alta |
| 🔄 HomeScreen.js | Pendente | Alta |
| 🔄 FinanceiroScreen.js | Pendente | Alta |
| 🔄 MatricularAlunoScreen.js | Pendente | Média |
| 🔄 AdicionarAlunoScreen.js | Pendente | Média |
| 🔄 AdicionarInstrutoraScreen.js | Pendente | Média |
| 🔄 ListarInstrutoras.js | Pendente | Média |
| 🔄 ListarPlanosScreen.js | Pendente | Baixa |
| 🔄 CriarPlanoScreen.js | Pendente | Baixa |
| 🔄 RegisterScreen.js | Pendente | Média |
| 🔄 EditProfileScreen.js | Pendente | Média |
| 🔄 AgendaInstrutoras.js | Pendente | Alta |
| 🔄 ScheduleManagementScreen.js | Pendente | Alta |
| 🔄 AtribuicaoInstrutoraScreen.js | Pendente | Média |
| 🔄 SetupScreen.js | Pendente | Baixa |

---

## 🎓 **7. Padrões e Boas Práticas**

### **✅ FAZER:**

1. **Usar funções helper:**
   ```javascript
   const result = await fetchList(API_ENDPOINTS.ALUNOS.BASE);
   ```

2. **Verificar sucesso:**
   ```javascript
   if (result.success) {
     // Sucesso
   } else {
     // Erro
   }
   ```

3. **Usar endpoints do config:**
   ```javascript
   API_ENDPOINTS.ALUNOS.DETAIL(alunoId)
   ```

### **❌ NÃO FAZER:**

1. **URL hardcoded:**
   ```javascript
   fetch('http://192.168.1.114:8000/api/alunos/') // ❌ NUNCA!
   ```

2. **Gerenciar token manualmente:**
   ```javascript
   const token = await AsyncStorage.getItem('@accessToken'); // ❌ Não precisa!
   ```

3. **Não verificar erros:**
   ```javascript
   const result = await fetchList(...);
   setData(result.data); // ❌ E se falhar?
   ```

---

## 🐛 **8. Troubleshooting**

### **Erro: "Cannot read property 'success' of undefined"**

**Causa:** Função não retornou resultado.

**Solução:** Sempre verifique se result existe:
```javascript
const result = await fetchList(...);
if (!result) return;

if (result.success) {
  // ...
}
```

### **Erro: "Network request failed"**

**Causa:** IP errado ou backend não está rodando.

**Solução:**
1. Verificar se backend está rodando: `docker-compose up`
2. Verificar IP em `config/api.js` linha 43
3. Verificar se device/emulator acessa o IP

### **Token não está sendo enviado**

**Causa:** Token não foi salvo no login.

**Solução:** O serviço salva automaticamente no login. Verifique se o login foi feito com a função `login()` do service.

---

## 📞 **9. Suporte**

- **Dúvidas:** Consulte este guia
- **Bugs:** Verifique logs com `console.log(result)`
- **Novos endpoints:** Adicione em `config/api.js`

---

**Criado com ❤️ para facilitar o desenvolvimento!** 🚀
