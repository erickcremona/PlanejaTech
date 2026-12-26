// Diagnostic-only, deterministic nonmusical calibration matching EC04 upload.
import { createHash } from 'node:crypto';
export function waveFixture(){const samples=4*48000,wave=Buffer.alloc(44+samples*2);wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(48000,24);wave.writeUInt32LE(96000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)wave.writeInt16LE((i%48<24?1:-1)*(i<samples/2?1500:9000),44+i*2);return wave;}
export const hash=b=>createHash('sha256').update(b).digest('hex');
