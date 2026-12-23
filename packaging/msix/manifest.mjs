import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const rehearsalIdentity=Object.freeze({name:'PlanejaTech.Homologacao',publisher:'CN=PlanejaTech MSIX CI Test',publisherDisplayName:'PlanejaTech - Teste CI',displayName:'PlanejaTech Homologação MSIX',version:'1.0.0.0'});
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');
const text=s=>typeof s==='string'&&s.trim()===s&&s.length>0&&s.length<=256&&!/[\u0000-\u001f\u007f]/u.test(s)&&!/[\uD800-\uDFFF]/u.test(s);
export function manifest({name,publisher,publisherDisplayName,displayName,version}={}, {rehearsal=false}={}){
 if(typeof name!=='string'||! /^[A-Za-z0-9][A-Za-z0-9.-]{2,49}$/.test(name)||!text(publisher)||!publisher.startsWith('CN=')||!text(publisherDisplayName)||!text(displayName)||typeof version!=='string'||! /^\d+\.\d+\.\d+\.0$/.test(version)||version.split('.').some(n=>Number(n)>65535||String(Number(n))!==n))throw Error('invalid_identity');
 if(rehearsal&&(name!==rehearsalIdentity.name||publisher!==rehearsalIdentity.publisher))throw Error('invalid_identity');
 const qa=rehearsal?' <Application Id="Qa" Executable="PlanejaTechQaLauncher.exe" uap10:RuntimeBehavior="packagedClassicApp" uap10:TrustLevel="mediumIL"><uap:VisualElements DisplayName="PlanejaTech QA (CI only)" Description="Prova fictícia" BackgroundColor="#FFFFFF" Square150x150Logo="Assets\\Square150x150Logo.png" Square44x44Logo="Assets\\Square44x44Logo.png"/></Application>':'';
 return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
 xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
 xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
 xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
 IgnorableNamespaces="uap uap10 rescap">
 <Identity Name="${name}" Publisher="${xml(publisher)}" Version="${version}" ProcessorArchitecture="x64"/>
 <Properties><DisplayName>${xml(displayName)}</DisplayName><PublisherDisplayName>${xml(publisherDisplayName)}</PublisherDisplayName><Logo>Assets\\StoreLogo.png</Logo></Properties>
 <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0"/></Dependencies>
 <Resources><Resource Language="pt-br"/></Resources>
 <Applications><Application Id="App" Executable="PlanejaTechLauncher.exe" uap10:RuntimeBehavior="packagedClassicApp" uap10:TrustLevel="mediumIL">
 <uap:VisualElements DisplayName="${xml(displayName)}" Description="Planejamento escolar - candidato de homologação" BackgroundColor="#FFFFFF" Square150x150Logo="Assets\\Square150x150Logo.png" Square44x44Logo="Assets\\Square44x44Logo.png"/>
 </Application>${qa}</Applications>
 <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>
`;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv.length!==3)throw Error('expected output path; rehearsal identity only');
 writeFileSync(process.argv[2],manifest(rehearsalIdentity,{rehearsal:true}),{flag:'wx'});
}
