import React from 'react';
import logoImg from '../assets/logo.jpg';

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh w-full bg-[#f5f4f0] flex flex-col items-center justify-center px-4 py-8 sm:px-6">
      <div className="w-full max-w-[420px] space-y-5">
        <header className="flex items-center justify-center gap-2.5">
          <img
            src={logoImg}
            alt="文档托管中心"
            className="w-9 h-9 rounded-full object-cover ring-1 ring-[#e5e2da] shadow-[0_6px_16px_-4px_rgba(28,25,23,0.18)] shrink-0"
          />
          <span className="text-[17px] font-bold text-[#1c1917] tracking-[-0.02em]">
            文档托管中心
          </span>
        </header>

        <main className="w-full bg-white rounded-[20px] border border-[#e5e2da] shadow-[0_18px_40px_-20px_rgba(28,25,23,0.14)] p-6 sm:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
