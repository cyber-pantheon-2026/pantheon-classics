import React, { useState } from 'react';
import { Cloud, Download, Upload, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  CLOUD_SAVE_FILENAME,
  connectGoogleDrive,
  downloadCloudSave,
  isCloudConnected,
  mergeSaveData,
  uploadCloudSave,
} from '../systems/save';
import type { ClassicsSaveData } from '../types/classics';

export interface CloudSaveModalProps {
  save: ClassicsSaveData;
  onReplaceSave: (next: ClassicsSaveData) => void;
  onClose: () => void;
}

export const CloudSaveModal: React.FC<CloudSaveModalProps> = ({
  save,
  onReplaceSave,
  onClose,
}) => {
  const { pick } = useI18n();
  const [connected, setConnected] = useState(isCloudConnected());
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleConnect = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await connectGoogleDrive();
      setConnected(true);
      setStatusMsg(
        pick({
          'zh-TW': '✓ 已連線 Google Drive AppData 雲端空間！',
          en: '✓ Connected to Google Drive AppData!',
          ja: '✓ Google Drive AppData に接続しました！',
        }),
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await uploadCloudSave(save);
      setConnected(true);
      setStatusMsg(
        pick({
          'zh-TW': `✓ 已備份至雲端 (${CLOUD_SAVE_FILENAME})`,
          en: `✓ Uploaded to cloud (${CLOUD_SAVE_FILENAME})`,
          ja: `✓ クラウドへ保存しました (${CLOUD_SAVE_FILENAME})`,
        }),
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const remote = await downloadCloudSave();
      setConnected(true);
      if (!remote) {
        setStatusMsg(
          pick({
            'zh-TW': '雲端尚無存檔紀錄，請先上傳備份。',
            en: 'No cloud save found yet. Upload first.',
            ja: 'クラウド上にセーブデータが見つかりません。',
          }),
        );
      } else {
        const merged = mergeSaveData(save, remote);
        onReplaceSave(merged);
        setStatusMsg(
          pick({
            'zh-TW': '✓ 已從雲端合併同步全部獎章與戰績！',
            en: '✓ Cloud save merged & synced!',
            ja: '✓ クラウドから戦績とメダルを同期しました！',
          }),
        );
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pc-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="pc-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="pc-modal-head">
          <div className="pc-modal-title">
            <Cloud size={18} />
            <span>
              {pick({
                'zh-TW': 'Google Drive 雲端存檔',
                en: 'Google Drive Cloud Save',
                ja: 'Google Drive クラウド保存',
              })}
            </span>
          </div>
          <button type="button" className="pc-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p className="pc-modal-desc">
          {pick({
            'zh-TW': `將 24 款遊戲的銅／銀／金獎章、勝場與派對設定同步至個人 Google Drive（${CLOUD_SAVE_FILENAME}）。`,
            en: `Sync medals, wins, and party presets across devices using your private Google Drive AppData (${CLOUD_SAVE_FILENAME}).`,
            ja: `24作品のメダル・勝績・パーティ設定を Google Drive (${CLOUD_SAVE_FILENAME}) に同期できます。`,
          })}
        </p>

        <div className="pc-modal-actions">
          {!connected && (
            <button type="button" className="pc-btn pc-btn--gold" disabled={busy} onClick={handleConnect}>
              <Cloud size={16} />
              {pick({
                'zh-TW': '登入連結 Google Drive',
                en: 'Connect Google Drive',
                ja: 'Google Drive に接続',
              })}
            </button>
          )}
          <div className="pc-modal-row">
            <button type="button" className="pc-btn" disabled={busy} onClick={handleUpload}>
              <Upload size={15} />
              {pick({ 'zh-TW': '上傳備份', en: 'Upload Save', ja: 'アップロード' })}
            </button>
            <button type="button" className="pc-btn" disabled={busy} onClick={handleDownload}>
              <Download size={15} />
              {pick({ 'zh-TW': '下載合併', en: 'Download & Merge', ja: 'ダウンロード同期' })}
            </button>
          </div>
        </div>

        {statusMsg && <div className="pc-modal-status">{statusMsg}</div>}
      </div>
    </div>
  );
};
