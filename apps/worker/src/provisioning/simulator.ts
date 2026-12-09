// Фейковый гипервизор: вместо создания VM ждёт случайное время и иногда падает,
// чего достаточно, чтобы погонять retry, DLQ и live-обновления статуса.
// Внедряется в ServerCommandHandler; в тестах подменяется.
import { Injectable } from '@nestjs/common';
import { config } from '../config';

export class SimulatedFailureError extends Error {
  constructor() {
    super('Simulated hypervisor failure');
    this.name = 'SimulatedFailureError';
  }
}

@Injectable()
export class Simulator {
  async provision(): Promise<string> {
    await this.wait();
    if (Math.random() < config.simulation.failureRate) throw new SimulatedFailureError();
    return `10.0.${this.randomInt(0, 255)}.${this.randomInt(2, 254)}`;
  }

  /** start / stop / delete в симуляции никогда не падают, а только занимают время. */
  async operate(): Promise<void> {
    await this.wait();
  }

  private wait(): Promise<void> {
    const { minDelayMs, maxDelayMs } = config.simulation;
    return new Promise((resolve) => setTimeout(resolve, this.randomInt(minDelayMs, maxDelayMs)));
  }

  private randomInt(min: number, max: number): number {
    return Math.floor(min + Math.random() * (max - min + 1));
  }
}
