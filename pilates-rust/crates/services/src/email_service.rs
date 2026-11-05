//! EmailService — envio de emails transacionais via SMTP (lettre).
//!
//! Config por env (mesmos nomes do projeto prontuario_rust / Zoho):
//!   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM_EMAIL, SMTP_FROM_NAME, BASE_URL
//!
//! Porta 465 → TLS implícito (`relay`); 587 → STARTTLS (`starttls_relay`).
//! Envia MultiPart (texto + HTML) para melhor entregabilidade.
//! Sem credenciais → modo "mock" (apenas loga), pro dev rodar sem SMTP.

use anyhow::{anyhow, Context, Result};
use lettre::{
    message::{header::ContentType, Mailbox, MultiPart, SinglePart},
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};

#[derive(Clone)]
pub struct EmailService {
    transport: Option<AsyncSmtpTransport<Tokio1Executor>>,
    from_email: String,
    from_name: String,
    base_url: String,
}

impl std::fmt::Debug for EmailService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("EmailService")
            .field("enabled", &self.transport.is_some())
            .field("from", &format!("{} <{}>", self.from_name, self.from_email))
            .field("base_url", &self.base_url)
            .finish()
    }
}

impl EmailService {
    /// Constrói a partir das variáveis de ambiente SMTP_*.
    pub fn from_env() -> Self {
        let host = std::env::var("SMTP_HOST").unwrap_or_default();
        let user = std::env::var("SMTP_USER").unwrap_or_default();
        let pass = std::env::var("SMTP_PASS").unwrap_or_default();
        let port: u16 = std::env::var("SMTP_PORT")
            .ok()
            .and_then(|p| p.parse().ok())
            .unwrap_or(587);
        let from_email = std::env::var("SMTP_FROM_EMAIL")
            .ok()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| user.clone());
        let from_name =
            std::env::var("SMTP_FROM_NAME").unwrap_or_else(|_| "mova".to_string());
        let base_url =
            std::env::var("BASE_URL").unwrap_or_else(|_| "http://localhost:8000".to_string());

        let transport = if host.is_empty() || user.is_empty() || pass.is_empty() {
            tracing::warn!(
                "SMTP não configurado (SMTP_HOST/USER/PASS vazios) — emails serão apenas logados (modo mock)"
            );
            None
        } else {
            // 465 → TLS implícito; caso contrário STARTTLS (587).
            let builder = if port == 465 {
                AsyncSmtpTransport::<Tokio1Executor>::relay(&host)
            } else {
                AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&host)
            };
            match builder {
                Ok(b) => {
                    tracing::info!("✅ SMTP configurado (host={host} port={port})");
                    Some(
                        b.port(port)
                            .credentials(Credentials::new(user.clone(), pass))
                            .build(),
                    )
                }
                Err(e) => {
                    tracing::error!("Falha ao configurar SMTP ({host}): {e} — modo mock");
                    None
                }
            }
        };

        Self {
            transport,
            from_email,
            from_name,
            base_url,
        }
    }

    /// URL base pública da API (para montar links de ativação).
    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    fn mailbox(name: &str, email: &str) -> Result<Mailbox> {
        let raw = if name.trim().is_empty() {
            email.to_string()
        } else {
            format!("{} <{}>", name.trim(), email)
        };
        raw.parse()
            .map_err(|_| anyhow!("endereço inválido: {raw}"))
    }

    async fn send(&self, to_email: &str, to_name: &str, subject: &str, html: String) -> Result<()> {
        let Some(transport) = &self.transport else {
            tracing::info!("[EMAIL:mock] to={to_email} | subject={subject}");
            return Ok(());
        };

        let from = Self::mailbox(&self.from_name, &self.from_email)?;
        let to = Self::mailbox(to_name, to_email)?;

        let plain = format!("{subject}\n\nAcesse: {}", self.base_url);
        let msg = Message::builder()
            .from(from)
            .to(to)
            .subject(subject)
            .multipart(
                MultiPart::alternative()
                    .singlepart(
                        SinglePart::builder()
                            .header(ContentType::TEXT_PLAIN)
                            .body(plain),
                    )
                    .singlepart(
                        SinglePart::builder()
                            .header(ContentType::TEXT_HTML)
                            .body(html),
                    ),
            )
            .context("falha ao montar mensagem")?;

        transport
            .send(msg)
            .await
            .context("falha ao enviar email via SMTP")?;
        tracing::info!("[EMAIL] enviado to={to_email} | subject={subject}");
        Ok(())
    }

    /// Email de ativação (instrutora): credenciais + link para ativar.
    pub async fn send_activation(
        &self,
        to_email: &str,
        to_name: &str,
        login: &str,
        senha: &str,
        link: &str,
    ) -> Result<()> {
        let html = wrap_html(
            to_name,
            &format!(
                r#"<p>Sua conta no <strong>mova</strong> foi criada. Para começar, ative sua conta:</p>
                   {}
                   <p style="margin-top:24px">Seus dados de acesso:</p>
                   {}
                   <p style="color:#a78bfa;font-size:13px">Por segurança, você deverá <strong>redefinir a senha no primeiro login</strong>.</p>"#,
                button("Ativar minha conta", link),
                credentials_box(login, senha),
            ),
        );
        self.send(to_email, to_name, "Ative sua conta — mova", html).await
    }

    /// Email de credenciais (aluno): login + senha + aviso de troca no 1º acesso.
    pub async fn send_credentials(
        &self,
        to_email: &str,
        to_name: &str,
        login: &str,
        senha: &str,
    ) -> Result<()> {
        let html = wrap_html(
            to_name,
            &format!(
                r#"<p>Sua conta no <strong>mova</strong> foi criada pelo seu estúdio. Use os dados abaixo para entrar:</p>
                   {}
                   <p style="color:#a78bfa;font-size:13px">Por segurança, você deverá <strong>redefinir a senha no primeiro login</strong>.</p>"#,
                credentials_box(login, senha),
            ),
        );
        self.send(to_email, to_name, "Seu acesso ao mova", html).await
    }

    /// Código de redefinição de senha (alunos, profissionais e instrutoras).
    pub async fn send_password_reset(&self, to_email: &str, to_name: &str, code: &str) -> Result<()> {
        let html = wrap_html(
            to_name,
            &format!(
                r#"<p>Recebemos um pedido para redefinir sua senha no <strong>mova</strong>.</p>
                   <div style="text-align:center;margin:24px 0">
                     <div style="display:inline-block;background:#0d0616;border:1px solid rgba(168,85,247,0.4);border-radius:14px;padding:18px 28px;color:#a855f7;font-size:30px;font-weight:bold;letter-spacing:8px">{code}</div>
                   </div>
                   <p>O código vale por <strong>1 hora</strong>. Se você não pediu, ignore este email.</p>"#
            ),
        );
        self.send(to_email, to_name, "Redefinição de senha — mova", html).await
    }

    /// Email de confirmação de cadastro (estúdio): link de ativação.
    pub async fn send_confirmation(&self, to_email: &str, link: &str) -> Result<()> {
        let html = wrap_html(
            "",
            &format!(
                r#"<p>Bem-vindo ao <strong>mova</strong>! Confirme seu email para ativar sua conta:</p>
                   {}"#,
                button("Confirmar email", link),
            ),
        );
        self.send(to_email, "", "Confirme seu email — mova", html).await
    }
}

// ---------- Templates HTML (marca mova, roxo neon) ----------

fn wrap_html(nome: &str, inner: &str) -> String {
    let saudacao = if nome.trim().is_empty() {
        "Olá!".to_string()
    } else {
        format!("Olá, {}!", nome.trim())
    };
    format!(
        r#"<!doctype html><html><body style="margin:0;background:#0d0616;padding:32px 0;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:480px;margin:0 auto;background:#160a28;border:1px solid rgba(168,85,247,0.35);border-radius:20px;padding:32px;color:#efe9ff">
    <div style="text-align:center;font-size:30px;font-weight:bold;color:#a855f7;letter-spacing:1px;margin-bottom:8px">mova</div>
    <h2 style="color:#ffffff;font-size:20px;margin:16px 0 8px">{saudacao}</h2>
    <div style="color:#cbb8f0;font-size:15px;line-height:22px">{inner}</div>
    <p style="color:#6b5b8a;font-size:12px;margin-top:32px;text-align:center">© mova — este é um email automático, não responda.</p>
  </div>
</body></html>"#
    )
}

fn button(label: &str, href: &str) -> String {
    format!(
        r#"<div style="text-align:center;margin:24px 0">
             <a href="{href}" style="display:inline-block;background:#8b3dff;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:12px">{label}</a>
           </div>"#
    )
}

fn credentials_box(login: &str, senha: &str) -> String {
    format!(
        r#"<div style="background:#0d0616;border:1px solid rgba(168,85,247,0.3);border-radius:12px;padding:16px;margin:12px 0">
             <div style="margin-bottom:8px"><span style="color:#8b7aa8">Login:</span> <strong style="color:#fff">{login}</strong></div>
             <div><span style="color:#8b7aa8">Senha provisória:</span> <strong style="color:#a855f7">{senha}</strong></div>
           </div>"#
    )
}
