// Plan is a tariff from the public price list (apps/site shows them, apps/panel
// lets you order one). The api serves plans from MySQL; this file only fixes
// the shape every client agrees on.

export interface Plan {
  id: string;
  name: string;
  cpu: number;
  ramGb: number;
  diskGb: number;
  /** Price in whole currency units per month; kept as a number for simplicity. */
  priceMonthly: number;
}
