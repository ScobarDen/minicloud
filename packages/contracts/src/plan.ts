// Plan — тариф из публичного прайс-листа (apps/site показывает тарифы, apps/panel
// позволяет заказать один из них). api отдаёт тарифы из MySQL; этот файл лишь
// фиксирует структуру, о которой договорились все клиенты.

export interface Plan {
  id: string;
  name: string;
  cpu: number;
  ramGb: number;
  diskGb: number;
  /** Цена в целых денежных единицах за месяц; для простоты хранится числом. */
  priceMonthly: number;
}
