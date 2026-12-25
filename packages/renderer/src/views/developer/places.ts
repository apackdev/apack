// Where the Developer page can be, which the shell keeps: back and forward, and a restart, lead there.
import type { RowsRequest } from '@apackdev/host/fe';

/** How many rows a table shows at a time */
export const PAGE = 100;

/** Which rows the Data page shows, and which of them beside the table */
export interface RowsPlace extends Omit<RowsRequest, 'from' | 'count'> {
  readonly from?: number;
  readonly id?: string;
}

/** Home is the Data page with no type chosen yet */
export interface DeveloperPlaces {
  readonly rows: RowsPlace;
  readonly query: object;
  readonly transaction: object;
  readonly logs: object;
}
