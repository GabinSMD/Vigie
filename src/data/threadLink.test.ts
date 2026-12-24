import { cleanProjectUrl, projectUrl, threadUrl } from './threadLink';

const FIL = 'https://claude.ai/code/project/chan_01AB?thread=cmsg_01CD';

describe('liens vers claude.ai', () => {
  it('trouve le fil dans la ligne d\'attribution d\'une PR', () => {
    expect(threadUrl(`_Requested by **X** · [project thread](${FIL})_\n\n## Résumé`)).toBe(FIL);
    expect(threadUrl(null)).toBeUndefined();
    expect(threadUrl('https://claude.ai/code/session_01AB')).toBeUndefined();
  });

  it.each([
    'https://claude.ai.example.org/code/project/chan_01AB?thread=cmsg_01CD',
    'http://claude.ai/code/project/chan_01AB?thread=cmsg_01CD',
    'https://claude.ai/code/project/chan_01AB/../../x?thread=cmsg_01CD',
    `${FIL}&next=https://example.org`,
  ])('refuse une autre forme : %s', (url) => expect(threadUrl(url)).toBeUndefined());

  it('n\'accepte comme adresse de projet que la forme claude.ai', () => {
    expect(projectUrl('https://claude.ai/code/project/chan_01AB')).toBe('https://claude.ai/code/project/chan_01AB');
    expect(projectUrl('javascript:alert(1)')).toBeUndefined();
    expect(projectUrl(FIL)).toBeUndefined();
  });

  it('nettoie une adresse copiée depuis le navigateur', () => {
    const propre = 'https://claude.ai/code/project/chan_01AB';
    expect(cleanProjectUrl(FIL)).toBe(propre);
    expect(cleanProjectUrl(` ${propre}/?overviewTab=x#y `)).toBe(propre);
    expect(cleanProjectUrl('https://claude.ai.example.org/code/project/chan_01AB')).toBeUndefined();
    expect(cleanProjectUrl('pas une adresse')).toBeUndefined();
  });
});
