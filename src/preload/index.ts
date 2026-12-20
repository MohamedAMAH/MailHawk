import { contextBridge, ipcRenderer } from "electron";
import type { MailHawkApi, MailHawkState } from "../shared/state";

const mailhawk: MailHawkApi = {
  getState: () => ipcRenderer.invoke("mailhawk:get-state"),
  onStateChanged(listener) {
    const forward = (_event: Electron.IpcRendererEvent, state: MailHawkState) => listener(state);
    ipcRenderer.on("mailhawk:state-changed", forward);
    return () => { ipcRenderer.removeListener("mailhawk:state-changed", forward); };
  },
  openWebmail: () => ipcRenderer.invoke("mailhawk:open-webmail"),
};

contextBridge.exposeInMainWorld("mailhawk", mailhawk);
