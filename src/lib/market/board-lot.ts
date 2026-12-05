/** PSE board lot table: the minimum number of shares per order at each
 * price level. You can only buy whole board lots on the main board. */
const BOARD_LOT_TABLE: { below: number; lot: number }[] = [
  { below: 0.01, lot: 1_000_000 },
  { below: 0.05, lot: 100_000 },
  { below: 0.5, lot: 10_000 },
  { below: 5, lot: 1_000 },
  { below: 50, lot: 100 },
  { below: 1000, lot: 10 },
];

export function pseBoardLot(price: number): number {
  for (const row of BOARD_LOT_TABLE) {
    if (price < row.below) return row.lot;
  }
  return 5;
}
