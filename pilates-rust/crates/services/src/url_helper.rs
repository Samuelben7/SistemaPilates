//! url_helper — build_absolute_uri compatível com `request.build_absolute_uri()` do Django.

/// Constrói URL absoluta a partir de path relativo e base.
pub fn build_absolute_uri(base: &str, path: &str) -> String {
    let base = base.trim_end_matches('/');
    let path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{}", path)
    };
    format!("{}{}", base, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn com_slash_no_base() {
        assert_eq!(
            build_absolute_uri("http://x.com/", "/media/1.png"),
            "http://x.com/media/1.png"
        );
    }

    #[test]
    fn sem_slash_no_path() {
        assert_eq!(
            build_absolute_uri("http://x.com", "media/1.png"),
            "http://x.com/media/1.png"
        );
    }
}
