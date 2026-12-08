// Fake hypervisor: instead of creating a VM it waits a random time and
// sometimes fails, which is enough to exercise retries, the DLQ and live
// status updates. Injected into ServerCommandHandler; tests replace it.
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

  /** start / stop / delete never fail in the simulation, they only take time. */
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
