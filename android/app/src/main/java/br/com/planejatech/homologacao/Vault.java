package br.com.planejatech.homologacao;
import java.security.KeyStore;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
final class Vault {
 private static final String ALIAS="PlanejaTech/Android/v1";
 private static final byte[] AAD=ALIAS.getBytes(StandardCharsets.UTF_8);
 private static synchronized SecretKey key(boolean create) throws Exception {
  KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
  if(!create)throw new SecurityException();KeyGenerator kg=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");kg.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());return kg.generateKey();
 }
 static byte[] protect(byte[] p)throws Exception {if(p==null||p.length==0||p.length>32000)throw new SecurityException();Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key(true));c.updateAAD(AAD);byte[] v=c.getIV(), enc=c.doFinal(p);if(v.length!=12)throw new SecurityException();byte[] out=new byte[1+v.length+enc.length];out[0]=1;System.arraycopy(v,0,out,1,v.length);System.arraycopy(enc,0,out,13,enc.length);Arrays.fill(enc,(byte)0);return out;}
 static byte[] unprotect(byte[] v)throws Exception{if(v==null||v.length<30||v.length>32768||v[0]!=1)throw new SecurityException();Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,Arrays.copyOfRange(v,1,13)));c.updateAAD(AAD);return c.doFinal(v,13,v.length-13);}
}
