/**
 * The card shown while the browser has taken the graphics away (a phone
 * backgrounding the tab, a driver reset, memory pressure). The game is paused
 * behind it. If the picture has not come back after a few seconds, the card
 * offers one button that reloads the game.
 */
const RELOAD_AFTER_MS = 4000;

export class ContextLossCard {
  private card: HTMLDivElement | null = null;
  private reloadTimer: number | null = null;

  show(): void {
    if (this.card) return;
    const card = document.createElement('div');
    card.className = 'bf-context-card';
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-live', 'assertive');
    Object.assign(card.style, {
      position: 'fixed', inset: '0', zIndex: '1000', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(11, 18, 36, 0.82)', padding: '16px', boxSizing: 'border-box',
    } satisfies Partial<CSSStyleDeclaration>);
    const panel = document.createElement('div');
    Object.assign(panel.style, {
      maxWidth: '420px', width: '100%', textAlign: 'center', padding: '22px 22px 20px', borderRadius: '6px',
      background: '#f3f6fb', color: '#152039', boxShadow: '0 6px 0 #091328',
      fontFamily: "Barlow, 'Segoe UI', sans-serif",
    } satisfies Partial<CSSStyleDeclaration>);
    const title = document.createElement('div');
    title.textContent = 'The picture took a nap!';
    Object.assign(title.style, {
      fontFamily: "'Barlow Condensed', 'Arial Narrow', sans-serif", fontWeight: '900', fontStyle: 'italic',
      fontSize: '30px', lineHeight: '1.05', marginBottom: '8px',
    } satisfies Partial<CSSStyleDeclaration>);
    const line = document.createElement('div');
    line.textContent = 'The game is paused. It will wake up in a moment.';
    Object.assign(line.style, { fontSize: '17px', fontWeight: '600', lineHeight: '1.3' } satisfies Partial<CSSStyleDeclaration>);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bf-button bf-button-green bf-button-big';
    button.textContent = 'Reload the game';
    button.style.marginTop = '16px';
    button.style.display = 'none';
    button.addEventListener('click', () => window.location.reload());
    panel.append(title, line, button);
    card.append(panel);
    document.body.append(card);
    this.card = card;
    this.reloadTimer = window.setTimeout(() => {
      line.textContent = 'It is taking a while. Reload to keep playing.';
      button.style.display = '';
      button.focus();
    }, RELOAD_AFTER_MS);
  }

  hide(): void {
    if (this.reloadTimer !== null) window.clearTimeout(this.reloadTimer);
    this.reloadTimer = null;
    this.card?.remove();
    this.card = null;
  }

  get shown(): boolean {
    return this.card !== null;
  }
}
