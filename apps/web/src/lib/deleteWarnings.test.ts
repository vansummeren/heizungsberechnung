import { beforeAll, describe, expect, it } from 'vitest';
import type { Circuit, HouseDetail, Manifold, PipeRun, Room } from '@hb/shared';
import i18n from '../i18n';
import { deleteCircuitText, deleteManifoldText, deleteRoomText } from './deleteWarnings';

const t = i18n.t.bind(i18n);
const run = (id: string, p: Partial<PipeRun>): PipeRun =>
  ({ id, circuitId: 'c1', fromGeneratorId: null, fromManifoldId: null, toManifoldId: null, toRoomId: null, ...p }) as PipeRun;

const house = {
  manifolds: [{ id: 'm1', name: 'Verteiler EG' }],
  rooms: [
    { id: 'r1', name: 'Wohnen', circuitId: 'c1' },
    { id: 'r2', name: 'Bad', circuitId: 'c1' },
    { id: 'r3', name: 'Büro', circuitId: 'c2' },
  ],
  pipeRuns: [
    run('p1', { fromGeneratorId: 'g1', toManifoldId: 'm1' }),
    run('p2', { fromManifoldId: 'm1', toRoomId: 'r1' }),
    run('p3', { circuitId: 'c2', fromGeneratorId: 'g1', toRoomId: 'r3' }),
  ],
} as unknown as HouseDetail;

describe('delete warnings', () => {
  beforeAll(() => i18n.changeLanguage('de-CH'));
  it('lists the runs from and to a manifold', () => {
    expect(deleteManifoldText(t, house, house.manifolds[0] as Manifold)).toBe(
      'Verteiler «Verteiler EG» löschen?\n\nDamit werden auch diese 2 Leitungen gelöscht:\n• Wärmeerzeuger → Verteiler EG\n• Verteiler EG → Wohnen',
    );
  });

  it('lists the run to a room, and only asks for a room without runs', () => {
    expect(deleteRoomText(t, house, house.rooms[0] as Room)).toBe(
      'Raum «Wohnen» mit seinen Heizflächen löschen?\n\nDamit wird auch diese Leitung gelöscht:\n• Verteiler EG → Wohnen',
    );
    expect(deleteRoomText(t, house, house.rooms[1] as Room)).toBe('Raum «Bad» mit seinen Heizflächen löschen?');
  });

  it('names the rooms that lose their circuit and lists the circuit runs', () => {
    expect(deleteCircuitText(t, house, { id: 'c1', name: 'Bodenheizung' } as Circuit)).toBe(
      'Heizkreis «Bodenheizung» löschen?\n\n' +
        'Die 2 Räume dieses Heizkreises bleiben erhalten, sind danach aber keinem Heizkreis mehr zugeordnet.\n\n' +
        'Damit werden auch diese 2 Leitungen gelöscht:\n• Wärmeerzeuger → Verteiler EG\n• Verteiler EG → Wohnen',
    );
    expect(deleteCircuitText(t, house, { id: 'c3', name: 'Leer' } as Circuit)).toBe('Heizkreis «Leer» löschen?');
  });
});
