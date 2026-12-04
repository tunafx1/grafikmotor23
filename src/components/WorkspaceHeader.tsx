import { useState, useEffect, useRef } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import { ChevronRight, Download, Wrench, CloudUpload, LogIn, Loader2, HardDrive, Pencil, Undo2, Redo2, Sparkles, ListChecks, MoreHorizontal } from 'lucide-react';
import { ProfileModal } from './ProfileModal';
import { TodoPanel } from './TodoPanel';
import { useTodos } from '../hooks/useTodos';

type Props = {
  templateName: string;
  isSigningIn?: boolean; userName: string | null; user?: FirebaseUser | null; cloudStatus: string; isCloudSynced: boolean;
  onLogin: () => void; onLogout: () => void; onSave: () => void;
  onTools?: () => void; onExport: () => void; exportPanelOpen?: boolean;
  onRename?: (newName: string) => void;
  onUserUpdated?: () => void;
  onOpenTemplates?: () => void;
  onOpenBatch?: () => void;
  isBatchActive?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  editorMode?: boolean;
};

export function WorkspaceHeader(p: Props) {
  const [isEditing, setIsEditing] = useState(false);
  const [tempName, setTempName] = useState(p.templateName);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isTodoOpen, setIsTodoOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const todos = useTodos();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTempName(p.templateName);
  }, [p.templateName]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  useEffect(() => {
    if (!isMoreOpen) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMoreOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [isMoreOpen]);

  const handleCommit = () => {
    setIsEditing(false);
    const trimmed = tempName.trim();
    if (trimmed && trimmed !== p.templateName && p.onRename) {
      p.onRename(trimmed);
    } else {
      setTempName(p.templateName);
    }
  };

  const activeUser = p.user && !p.user.isAnonymous ? p.user : null;
  const initialLetter = activeUser ? ((activeUser.displayName || activeUser.email || 'K')[0]).toUpperCase() : 'K';

  return (
    <>
      <header id="app-header" className="workspace-header" data-mode={p.editorMode ? 'editor' : 'library'}>
        <div className="workspace-brand">
          <div className="workspace-mark">
            <img src="/brand/mark.svg" alt="Grafik Motoru" className="workspace-logo-img" />
          </div>
          <span>grafik<span className="brand-light">motoru</span><small>TASARIM STÜDYOSU</small></span>
        </div>

        {p.editorMode && <div className="workspace-breadcrumb min-w-0 flex items-center gap-1.5 overflow-hidden">
          <button
            type="button"
            onClick={p.onOpenTemplates}
            className="workspace-breadcrumb-root hover:text-[#FF6B1A] transition flex items-center gap-1 cursor-pointer bg-transparent border-0 p-0 shrink-0 text-xs text-[rgba(255,255,255,0.7)]"
            title="Şablonlarım & Çalışmalarım Menüsünü Aç"
          >
            <span className="hidden sm:inline">Çalışmalarım</span>
            <span className="sm:hidden font-bold text-[#FF6B1A]">← Menü</span>
          </button>
          <ChevronRight size={13} className="opacity-40 shrink-0" />
          {isEditing ? (
            <input
              ref={inputRef}
              type="text"
              className="workspace-title-inline-input text-xs max-w-[130px] sm:max-w-[200px]"
              value={tempName}
              onChange={e => setTempName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleCommit();
                if (e.key === 'Escape') {
                  setTempName(p.templateName);
                  setIsEditing(false);
                }
              }}
              onBlur={handleCommit}
              maxLength={60}
            />
          ) : (
            <button
              type="button"
              className="workspace-title-btn truncate max-w-[140px] sm:max-w-[220px]"
              onClick={() => p.onRename && setIsEditing(true)}
              title={p.onRename ? 'Tasarım adını düzenlemek için tıklayın' : p.templateName}
            >
              <strong title={p.templateName} className="truncate block">{p.templateName}</strong>
              {p.onRename && <Pencil size={11} className="workspace-title-pencil shrink-0" />}
            </button>
          )}
        </div>}

        {/* Prominent Primary CTA: Toplu Tasarım Üret (Sitenin Asıl Amacı) */}
        {p.editorMode && p.onOpenBatch && (
          <button
            type="button"
            onClick={p.onOpenBatch}
            className="workspace-button ws-collapse"
            title="Fotoğrafları, şablonu ve üretim komutunu değiştir"
          >
            <Sparkles size={14} />
            <span>Üretim ayarları</span>
          </button>
        )}

        <div className="workspace-header-actions">
          {/* Undo / Redo */}
          {p.editorMode && p.onUndo && (
            <button
              type="button"
              className="workspace-icon-button disabled:opacity-30"
              onClick={p.onUndo}
              disabled={!p.canUndo}
              title="Geri Al (Cmd/Ctrl + Z)"
              aria-label="Geri Al"
            >
              <Undo2 size={15} />
            </button>
          )}
          {p.editorMode && p.onRedo && (
            <button
              type="button"
              className="workspace-icon-button ws-collapse disabled:opacity-30"
              onClick={p.onRedo}
              disabled={!p.canRedo}
              title="İleri Al (Cmd/Ctrl + Y)"
              aria-label="İleri Al"
            >
              <Redo2 size={15} />
            </button>
          )}

          {/* Unified Save Status */}
          {p.editorMode && <div className="workspace-save-status" role="status">
            {p.cloudStatus === 'syncing' ? (
              <span className="ws-status-badge syncing">
                <Loader2 size={13} className="animate-spin text-[#FF6B1A]"/>
                <span>Kaydediliyor...</span>
              </span>
            ) : p.userName && p.isCloudSynced && p.cloudStatus === 'synced' ? (
              <span className="ws-status-badge synced">
                <span className="ws-status-dot-green" />
                <span>Tüm cihazlarda güncel</span>
              </span>
            ) : p.cloudStatus === 'error' ? (
              <span className="ws-status-badge error text-red-400">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 mr-1" />
                <span>Kaydetme başarısız</span>
              </span>
            ) : (
              <span className="ws-status-badge local">
                <HardDrive size={13}/>
                <span>Bu cihazda kayıtlı</span>
              </span>
            )}
          </div>}

          {p.editorMode && p.userName && (!p.isCloudSynced || p.cloudStatus === 'error') && (
            <button className="workspace-button ws-save-btn" onClick={p.onSave}>
              <CloudUpload size={15}/>
              <span>Kaydet</span>
            </button>
          )}

          {p.editorMode && p.onTools && (
            <button className="workspace-icon-button ws-collapse" onClick={p.onTools} title="Medya araçları" aria-label="Medya araçları">
              <Wrench size={16}/>
            </button>
          )}

          <button
            type="button"
            className="workspace-icon-button ws-collapse relative"
            onClick={() => setIsTodoOpen(v => !v)}
            title="Yapılacaklar"
            aria-label="Yapılacaklar"
          >
            <ListChecks size={16}/>
            {todos.pendingCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#FF6B1A] px-1 text-[9px] font-bold leading-none text-white">
                {todos.pendingCount > 9 ? '9+' : todos.pendingCount}
              </span>
            )}
          </button>

          {/* Mobile editor: secondary actions collapse into one menu */}
          {p.editorMode && (
            <button
              type="button"
              className="workspace-icon-button ws-more-btn relative"
              onClick={() => setIsMoreOpen(v => !v)}
              aria-label="Diğer işlemler"
              aria-expanded={isMoreOpen}
              title="Diğer işlemler"
            >
              <MoreHorizontal size={18}/>
              {todos.pendingCount > 0 && <span className="ws-more-dot" />}
            </button>
          )}

          {/* Profile Avatar Button if logged in, or Login button if guest */}
          {activeUser ? (
            <button 
              type="button" 
              className="workspace-profile-btn" 
              onClick={() => setIsProfileOpen(true)}
              title={`${activeUser.displayName || activeUser.email || 'Hesabım'} — Profil ve Şifre Ayarları`}
              aria-label="Profil ve Şifre Ayarları"
            >
              {activeUser.photoURL ? (
                <img 
                  src={activeUser.photoURL} 
                  alt={activeUser.displayName || 'Profil'} 
                  className="ws-avatar-img" 
                />
              ) : (
                <div className="ws-avatar-fallback">
                  {initialLetter}
                </div>
              )}
              <span className="ws-profile-dot-online" />
            </button>
          ) : (
            <button 
              className="workspace-button workspace-account" 
              disabled={p.isSigningIn} 
              aria-busy={p.isSigningIn} 
              onClick={p.onLogin} 
              title="Giriş yap"
              aria-label="Giriş yap"
            >
              {p.isSigningIn ? <Loader2 size={15} className="animate-spin"/> : <LogIn size={15}/>}
              <span>{p.isSigningIn ? 'Giriş yapılıyor…' : 'Giriş yap'}</span>
            </button>
          )}

          {/* Prominent Download Button */}
          {p.editorMode && <button
            className="workspace-button workspace-primary ws-export-btn" 
            onClick={p.onExport} 
            aria-label="İndir" 
          >
            <Download size={15}/>
            <span>İndir</span>
          </button>}
        </div>
      </header>

      {isMoreOpen && (
        <>
          <div className="ws-more-backdrop" onClick={() => setIsMoreOpen(false)} />
          <div className="ws-more-menu" role="menu">
            {p.onOpenBatch && (
              <button type="button" role="menuitem" onClick={() => { setIsMoreOpen(false); p.onOpenBatch?.(); }}>
                <Sparkles size={16}/> Üretim ayarları
              </button>
            )}
            {p.onRedo && (
              <button type="button" role="menuitem" disabled={!p.canRedo} onClick={() => { setIsMoreOpen(false); p.onRedo?.(); }}>
                <Redo2 size={16}/> İleri al
              </button>
            )}
            {p.onTools && (
              <button type="button" role="menuitem" onClick={() => { setIsMoreOpen(false); p.onTools?.(); }}>
                <Wrench size={16}/> Medya araçları
              </button>
            )}
            <button type="button" role="menuitem" onClick={() => { setIsMoreOpen(false); setIsTodoOpen(true); }}>
              <ListChecks size={16}/> Yapılacaklar
              {todos.pendingCount > 0 && <span className="ws-more-count">{todos.pendingCount > 9 ? '9+' : todos.pendingCount}</span>}
            </button>
            {p.onExport && (
              <button type="button" role="menuitem" className="text-[#FF6B1A] font-semibold" onClick={() => { setIsMoreOpen(false); p.onExport?.(); }}>
                <Download size={16} className="text-[#FF6B1A]"/> Tasarımı İndir
              </button>
            )}
          </div>
        </>
      )}

      <TodoPanel
        isOpen={isTodoOpen}
        onClose={() => setIsTodoOpen(false)}
        todos={todos.todos}
        addTodo={todos.addTodo}
        toggleTodo={todos.toggleTodo}
        updateTodo={todos.updateTodo}
        deleteTodo={todos.deleteTodo}
        clearCompleted={todos.clearCompleted}
        moveTodo={todos.moveTodo}
      />

      {/* Account Settings & Password Management Modal */}
      {activeUser && (
        <ProfileModal
          isOpen={isProfileOpen}
          onClose={() => setIsProfileOpen(false)}
          user={activeUser}
          onLogout={p.onLogout}
          onUserUpdated={p.onUserUpdated}
        />
      )}
    </>
  );
}
