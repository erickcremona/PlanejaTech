// LG03 isolated candidate: never treat free text as de-identified by a regex.
// The closed catalog uses only these reviewed fictional values; the separately
// approved free-text mode has its own policy and defensive local screen.
// No user-supplied name, project fields, student data, asset or character IDs.
export const creativePrivacyPolicy='creative-neutral-catalog-v1';
export const creativeFreeTextPolicy='creative-free-reviewed-v1';
export const creativeThemes=Object.freeze({
 'paper-animals':'Animais fictícios de papel, sem pessoas reais.',
 'magic-garden':'Jardim imaginário com plantas e criaturas fictícias.',
 'ocean-friends':'Criaturas marinhas fictícias explorando um oceano imaginário.',
 'shapes-colors':'Formas e cores em uma composição fictícia.',
 'sky-adventure':'Aventura de nuvens e estrelas imaginárias.',
 'forest-story':'Uma história de floresta com personagens fictícios.'
});
export const creativeStyles=Object.freeze({
 collage:'Colagem de papel',
 watercolor:'Aquarela suave',
 geometric:'Ilustração geométrica',
 simple:'Traços simples e cores suaves'
});
export function creativeCatalogFields(themeKey,styleKey){
 if(typeof themeKey!=='string'||typeof styleKey!=='string'||!Object.hasOwn(creativeThemes,themeKey)||!Object.hasOwn(creativeStyles,styleKey))throw Error('privacy_catalog_required');
 return {description:creativeThemes[themeKey],style:creativeStyles[styleKey]};
}
