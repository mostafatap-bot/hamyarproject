
import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface DeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  children?: React.ReactNode;
}

const DeleteModal: React.FC<DeleteModalProps> = ({ isOpen, onClose, onConfirm, title, description, children }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-md animate-fadeIn">
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl p-7 w-full max-w-md text-center border border-slate-200/70 dark:border-slate-800">
        <div className="w-14 h-14 bg-red-50 dark:bg-red-950/50 text-red-500 rounded-full mx-auto flex items-center justify-center mb-3.5">
          <AlertTriangle size={28}/>
        </div>
        <h3 className="text-lg font-black text-stone-800 dark:text-slate-100">{title}</h3>
        <p className="text-sm text-stone-500 dark:text-slate-400 mt-2 leading-relaxed">{description}</p>
        {children && <div className="mt-4 text-right">{children}</div>}
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer">انصراف</button>
          <button onClick={onConfirm} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold hover:bg-red-700 transition-colors cursor-pointer">تایید و حذف</button>
        </div>
      </div>
    </div>
  );
};

export default DeleteModal;
