package br.com.planejatech.homologacao;

/** One leading 1024-sample AAC frame at 48 kHz in an imported MP4 only.
 * Keep encoded timestamps; exclude independently decoded priming samples
 * from playable timing and amplitude. Never enable for output verification. */
final class StudioClipPriming {
 private static final long FRAME_US=21333, MAX_PRIMING_US=21334, EDGE_US=1000;
 private StudioClipPriming(){}
 static boolean allowLeading(boolean enabled,long previous,long pts){
  return enabled&&previous==Long.MIN_VALUE&&pts>=-MAX_PRIMING_US&&pts<0;
 }
 static boolean follows(boolean priming,long previous,long pts){
  return !priming||previous>=0||previous==Long.MIN_VALUE||
    (pts>=0&&pts<=EDGE_US&&Math.abs((pts-previous)-FRAME_US)<=EDGE_US);
 }
 static boolean allowOutput(boolean enabled,boolean inputPriming,boolean outputPriming,long previous,long pts){
  return inputPriming&&!outputPriming&&allowLeading(enabled,previous,pts);
 }
 static boolean validSamples(int samples){return samples>0&&samples<=1024;}
}
