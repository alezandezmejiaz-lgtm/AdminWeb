import { describe, expect, it } from 'vitest';

const plantillas = async (nombre: string) => {
  const fs: { readFileSync: (ruta: URL, codificacion: string) => string } = await import('node:fs' as string);
  return fs.readFileSync(new URL(nombre, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
};
const secciones = (contenido: string) => new Map(contenido.trim().split(/\n\s*\n/).map(bloque => {
  const [ruta, ...cabeceras] = bloque.split('\n');
  return [ruta, new Map(cabeceras.map(cabecera => {
    const [nombre, ...valor] = cabecera.trim().split(':');
    return [nombre, valor.join(':').trim()];
  }))];
}));

describe('plantillas de Cloudflare Pages para AdminWeb', () => {
  it('protege rutas, reserva el origen API y permite estilos inline que Angular inserta en tiempo de ejecución', async () => {
    const contenido = await plantillas('./_headers.plantilla');
    const cabeceras = secciones(contenido).get('/*');
    expect(cabeceras).toBeDefined();
    expect(cabeceras?.get('Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
    expect(cabeceras?.get('X-Content-Type-Options')).toBe('nosniff');
    expect(cabeceras?.get('X-Frame-Options')).toBe('DENY');
    expect(cabeceras?.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(cabeceras?.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=(), payment=()');
    expect(cabeceras?.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    const csp = cabeceras?.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp.split(';').map(directiva => directiva.trim()).filter(directiva => directiva.startsWith('script-src '))).toEqual(["script-src 'self' https://js.pusher.com"]);
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp.split(';').map(directiva => directiva.trim()).filter(directiva => directiva.startsWith('connect-src '))).toEqual(["connect-src 'self' __API_ORIGEN__ https://*.pushnotifications.pusher.com"]);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('tile.openstreetmap.org');
    expect(csp.match(/__API_ORIGEN__/g)).toHaveLength(1);
    expect(contenido.match(/__API_ORIGEN__/g)).toHaveLength(1);
  });

  it('evita almacenar documentos y datos, e inmoviliza solo los JS y CSS del build con hash', async () => {
    const reglas = secciones(await plantillas('./_headers.plantilla'));
    for (const ruta of ['/*', '/index.html', '/*.json', '/api/*']) {
      expect(reglas.get(ruta)?.get('Cache-Control')).toBe('no-store');
    }
    for (const ruta of ['/*.js', '/*.css']) {
      expect(reglas.get(ruta)?.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    }
    expect(reglas.has('/*.png')).toBe(false);
    expect(reglas.has('/*.woff2')).toBe(false);
  });

  it('redirige rutas de la aplicación sin cambiar el código de respuesta', async () => {
    expect(await plantillas('./_redirects')).toBe('/* /index.html 200\n');
  });

  it('no incluye secretos ni orígenes HTTPS reales en las plantillas', async () => {
    const contenido = [await plantillas('./_headers.plantilla'), await plantillas('./_redirects')].join('\n');
    expect(contenido.match(/https?:\/\/[^\s;]+/gi)?.sort()).toEqual(['https://*.pushnotifications.pusher.com', 'https://js.pusher.com']);
    expect(contenido).not.toMatch(/(?:secret|password|contrasena|token|authorization|api[_-]?key)\s*[:=]/i);
  });
});
