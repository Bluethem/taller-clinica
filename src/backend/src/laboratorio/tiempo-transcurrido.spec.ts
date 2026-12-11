import { describe, expect, it } from 'vitest';
import { tiempoTranscurrido } from './laboratorio.service.js';

describe('tiempoTranscurrido (reemplaza las metas fijas de 2 h / 4 h)', () => {
  const ahora = new Date('2026-12-10T15:00:00Z');

  it.each([
    ['2026-12-10T14:35:00Z', 'hace 25 min'],
    ['2026-12-10T12:00:00Z', 'hace 3 h'],
    ['2026-12-08T15:00:00Z', 'hace 2 d'],
    ['2026-12-10T15:05:00Z', 'hace 0 min'],
  ])('%s → %s', (desde, esperado) => {
    expect(tiempoTranscurrido(desde, ahora)).toBe(esperado);
  });

  it('sin fecha no inventa un tiempo', () => {
    expect(tiempoTranscurrido(null, ahora)).toBe('sin fecha');
  });
});
