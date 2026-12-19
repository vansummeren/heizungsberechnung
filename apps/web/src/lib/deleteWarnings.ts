import { runFrom, runTo, type Circuit, type HouseDetail, type Manifold, type PipeRun, type Room } from '@hb/shared';
import type { TFunction } from 'i18next';

/** Label of a pipe run: "Wärmeerzeuger → Verteiler EG". */
export function runLabel(house: HouseDetail, run: PipeRun, generatorName: string): string {
  const name = (ref: ReturnType<typeof runFrom>) =>
    !ref
      ? '?'
      : ref.kind === 'generator'
        ? generatorName
        : ref.kind === 'manifold'
          ? (house.manifolds.find((m) => m.id === ref.id)?.name ?? '?')
          : (house.rooms.find((r) => r.id === ref.id)?.name ?? '?');
  return `${name(runFrom(run))} → ${name(runTo(run))}`;
}

/*
 * The server deletes the pipe runs from and to a manifold, to a room and of a circuit
 * with it (ON DELETE CASCADE), so the confirmation names them.
 */

function withRuns(t: TFunction, house: HouseDetail, lines: string[], runs: PipeRun[]): string {
  if (runs.length === 0) return lines.join('\n\n');
  const generatorName = t('plan.generatorNode');
  const list = runs.map((p) => `• ${runLabel(house, p, generatorName)}`).join('\n');
  return [...lines, `${t('plan.deleteRuns', { count: runs.length })}\n${list}`].join('\n\n');
}

export function deleteManifoldText(t: TFunction, house: HouseDetail, manifold: Manifold): string {
  const runs = house.pipeRuns.filter((p) => p.fromManifoldId === manifold.id || p.toManifoldId === manifold.id);
  return withRuns(t, house, [t('plan.deleteManifoldConfirm', { name: manifold.name })], runs);
}

export function deleteRoomText(t: TFunction, house: HouseDetail, room: Room): string {
  const runs = house.pipeRuns.filter((p) => p.toRoomId === room.id);
  return withRuns(t, house, [t('house.deleteRoomConfirm', { name: room.name })], runs);
}

export function deleteCircuitText(t: TFunction, house: HouseDetail, circuit: Circuit): string {
  const runs = house.pipeRuns.filter((p) => p.circuitId === circuit.id);
  const rooms = house.rooms.filter((r) => r.circuitId === circuit.id).length;
  const lines = [t('house.deleteCircuitConfirm', { name: circuit.name })];
  if (rooms > 0) lines.push(t('house.deleteCircuitRooms', { count: rooms }));
  return withRuns(t, house, lines, runs);
}
