export const PANEL_PATH = 'sidepanel.html';

export function openPanel(tabId: number, path: string = PANEL_PATH): void {
  void chrome.sidePanel.setOptions({ tabId, path, enabled: true });
  chrome.sidePanel.open({ tabId }).catch(error => console.warn('[panel] open failed', error));
}

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);

chrome.action.onClicked.addListener(tab => {
  if (tab.id !== undefined) openPanel(tab.id);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (tab?.id === undefined) return;
  if (command === 'open-panel') openPanel(tab.id);
});
