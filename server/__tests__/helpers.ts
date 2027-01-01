import { describe } from "bun:test";

export const describeWithBd = Bun.which("bd") === null ? describe.skip : describe;
