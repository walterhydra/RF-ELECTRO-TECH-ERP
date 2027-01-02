import React from 'react';
import './rm-store.css';

export default function RmStoreLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="rm-store-shell min-h-full">{children}</div>;
}
