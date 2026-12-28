import { describe, expect, it } from 'vitest';

describe('proxy de desarrollo de AdminWeb', () => {
  it('reenvía las fotografías públicas de productos al mismo Backend que la API', async () => {
    const fs: { readFileSync: (ruta: string, codificacion: string) => string } = await import('node:fs' as string);
    const proxy = JSON.parse(fs.readFileSync('proxy.conf.json', 'utf8'));
    expect(proxy['/imagenes']).toEqual({ target: 'http://127.0.0.1:3000' });
    expect(proxy['/imagenes'].target).toBe(proxy['/api/admin'].target);
    expect(proxy['/imagenes'].target).toBe(proxy['/api/usuarios'].target);
  });
});
