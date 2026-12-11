'use client';
import React from 'react';

interface MetallicCardProps {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
  onClick?: () => void;
  accent?: string;
}

export default function MetallicCard({ children, className = '', hover = true, onClick, accent }: MetallicCardProps) {
  return (
    <div
      onClick={onClick}
      className={`metallic-card relative overflow-hidden ${hover ? 'metallic-card--klikbaar' : ''} ${className}`}
    >
      {accent && (
        <div
          className="absolute inset-x-0 top-0 h-px"
          style={{ background: `linear-gradient(to right, transparent, ${accent}, transparent)` }}
        />
      )}
      {children}
    </div>
  );
}
