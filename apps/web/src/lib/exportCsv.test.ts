import { describe, expect, it } from 'vitest';
import type { HouseExport } from '@hb/shared';
import i18n from '../i18n';
import { fileName, roomsCsv } from './exportCsv';

await i18n.changeLanguage('de-CH');

const x: HouseExport = {
  format: 'heizungsabgleich-export',
  version: 1,
  exportedAt: '2027-01-10T12:00:00.000Z',
  house: { name: 'Haus "Am Bach"', insulationGrade: null },
  generators: [],
  floors: [],
  manifolds: [],
  pipeRuns: [],
  heatLoad: {
    settings: { designOutdoorC: null, airChangeRate: 0.5, thermalBridgeWM2K: 0.1, tempUnheatedC: 10, tempCellarC: 10, tempGroundC: 10, tempAtticC: null },
    hWK: 0,
    zoneW: 0,
    loadW: null,
    consumption: null,
  },
  circuits: [{
    id: 'c1', name: 'Heizkörper', supplyLevel: 'high', slope: 1.2, shift: -3, slopeLabel: null, shiftLabel: null,
    minSupplyTempC: null, status: 'tuning', supplyTempC: [{ outdoorC: -10, supplyC: 56.4 }],
  }],
  rooms: [
    {
      id: 'r1', name: '=Bad; OG', floor: 'OG', circuitId: 'c1', circuitName: 'Heizkörper', targetTempC: 24, volumeM3: null,
      undersizedSuspect: true, undersizedNote: null, supplyLengthM: 14.25,
      lastFeedback: { feedback: 'too_cold', at: '2027-01-09T08:00:00.000Z' },
      emitters: [
        { name: null, type: 'radiator', valveType: 'standard', setting: 4.5, scaleMax: 6, flowLMin: null },
        { name: 'Handtuch', type: 'radiator', valveType: 'afc', setting: 3, scaleMax: 6, flowLMin: null },
      ],
      envelope: { floorAreaM2: 12, airChangeRate: 0.5, hWK: 25.66, zoneW: 0, loadW: 718.4, incomplete: false, surfaces: [] },
    },
    { id: 'r2', name: 'Keller', floor: null, circuitId: null, circuitName: null, targetTempC: 18, volumeM3: 40,
      undersizedSuspect: false, undersizedNote: null, lastFeedback: null,
      supplyLengthM: null, emitters: [], envelope: null },
  ],
  processes: [],
};

describe('CSV export (D-36)', () => {
  const lines = roomsCsv(x, i18n.t).split('\r\n');

  it('starts with a BOM and a translated header', () => {
    expect(lines[0]!.startsWith('\uFEFFGeschoss;Raum;Heizkreis;Zieltemperatur (°C)')).toBe(true);
  });

  it('writes one row per emitter, a room without one gets a row, and defuses formulas', () => {
    expect(lines).toHaveLength(5); // header, 2 emitters, 1 empty room, trailing newline
    expect(lines[1]).toBe(
      'OG;"\'=Bad; OG";Heizkörper;24;;12;25.7;718;Nein;Heizkörper;Heizkörper;Voreinstellbar;4.5;6;;Ja;Zu kalt;' +
        lines[1]!.split(';')[18] + ';1.2;-3;56.4;14.25',
    );
    expect(lines[2]).toContain(';Handtuch;Heizkörper;AFC (automatische Durchflussregelung);3;6;');
    expect(lines[3]).toBe(';Keller;;18;40;;;;;;;;;;;Nein;;;;;;');
  });

  it('adds the heat load estimate per room (D-42), empty without envelope', () => {
    expect(lines[0]).toContain(';Volumen (m³);Fläche (m²);Wärmeverlust H (W/K);Heizlast (W, geschätzt);Hülle unvollständig;');
    expect(lines[2]).toContain(';12;25.7;718;Nein;Handtuch;');
  });

  it('names the file after the house and the date', () => {
    expect(fileName(x, 'csv')).toBe('Haus-Am-Bach-2027-01-10.csv');
  });
});
