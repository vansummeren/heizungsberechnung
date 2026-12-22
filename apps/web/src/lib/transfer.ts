import { TRANSFER_FORMAT, TRANSFER_MAX_BYTES, TRANSFER_VERSION } from '@hb/shared';

/** What a transfer file holds, shown before it is imported (D-47). */
export interface TransferPreview {
  exportedAt: string;
  houses: { name: string; rooms: number; plans: number; processes: number }[];
}
export type TransferProblem = 'transfer_too_large' | 'not_a_transfer' | 'transfer_newer';

/** Reads the file on the device, for the overview only; the server checks it in full. */
export async function readTransfer(file: Blob): Promise<TransferPreview | TransferProblem> {
  if (file.size > TRANSFER_MAX_BYTES) return 'transfer_too_large';
  try {
    const x = JSON.parse(await file.text()) as {
      format?: unknown;
      version: number;
      exportedAt: string;
      houses: { house: { name: string }; tables: Record<'rooms' | 'balancing_processes', unknown[]> & { floors: { plan: string | null }[] } }[];
    };
    if (x.format !== TRANSFER_FORMAT) return 'not_a_transfer';
    if (x.version > TRANSFER_VERSION) return 'transfer_newer';
    return {
      exportedAt: x.exportedAt,
      houses: x.houses.map(({ house, tables }) => ({
        name: house.name,
        rooms: tables.rooms.length,
        plans: tables.floors.filter((f) => f.plan).length,
        processes: tables.balancing_processes.length,
      })),
    };
  } catch {
    return 'not_a_transfer';
  }
}
