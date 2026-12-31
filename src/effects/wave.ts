export const WATER_CONSTANTS = [
  { frequency: 0.021, speed: 1.7, height: 3 },
  { frequency: 0.047, speed: -2.6, height: 2 },
  { frequency: 0.093, speed: 4.1, height: 1.2 },
] as const;

export function waveOffset(x: number, time: number, amplitude: number) {
  'worklet';
  let sum = 0;
  for (const wave of WATER_CONSTANTS) {
    sum += Math.sin(x * wave.frequency + time * wave.speed) * wave.height;
  }
  return amplitude * sum;
}
