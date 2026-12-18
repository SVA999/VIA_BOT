# ADR-0006 — Acceso al panel sin contraseñas

- **Estado**: aceptada
- **Fecha**: 2026-12-17

## Contexto
Los padres no deben recordar contraseñas. Ya están identificados en Telegram.

## Decisión
- El bot da un **enlace de un solo uso** (`/panel`): token aleatorio de 32 caracteres, válido 15 minutos, guardado solo como **hash SHA-256**.
- Al abrirlo se crea una **sesión** de 30 días: cookie `HttpOnly`, `Secure`, `SameSite=Lax`, prefijo `__Host-`; en la base solo se guarda el hash.
- Permisos por libro en cada consulta; el admin administra la estructura pero **no ve movimientos personales ajenos**.
- Formularios: CSRF por cabecera `Origin`; validación de montos, fechas y longitudes en el servidor.
- Cabeceras: CSP `default-src 'none'` con `script-src 'self'` y `style-src 'self'` (sin código en línea), `frame-ancestors 'none'`,
  `Referrer-Policy: no-referrer` (el token de acceso no se filtra), `Cache-Control: no-store`.

## Consecuencias
- (+) Sin contraseñas que robar ni recordar; la seguridad se apoya en la cuenta de Telegram.
- (−) Si alguien toma el Telegram de una persona, puede entrar a su panel. Mitigación: cerrar sesiones desde Administrar (iteración futura).
