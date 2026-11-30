// Déclarations minimales de jsfxr@1.4.1 (le paquet ne fournit pas de types).
declare module 'jsfxr' {
  export interface SfxrParams {
    [key: string]: unknown;
    wave_type: number;
    sound_vol: number;
    sample_rate: number;
    sample_size: number;
    mutate(): SfxrParams;
    fromJSON(struct: Record<string, unknown>): SfxrParams;
  }
  export interface SfxrWave {
    /** Échantillons flottants avant quantification. */
    buffer: number[];
    clipping: number;
  }
  export const sfxr: {
    generate(algorithm: string, options?: { sound_vol?: number; sample_rate?: number; sample_size?: number }): SfxrParams;
    toWave(synthdef: SfxrParams | Record<string, unknown>): SfxrWave;
    toBuffer(synthdef: SfxrParams | Record<string, unknown>): number[];
    b58encode(synthdef: SfxrParams | Record<string, unknown>): string;
  };
  const jsfxr: { sfxr: typeof sfxr };
  export default jsfxr;
}
