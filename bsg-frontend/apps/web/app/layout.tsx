import '@bsg/ui-styles/global.css';
import type {Metadata} from 'next'
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/inter/latin-800.css';
import React, {ReactNode} from "react";
import WebShell from './web-shell';

export const metadata: Metadata = {
    title: 'BSG | LeetCode, together.',
    description: 'Turn LeetCode practice into friendly competition. Create private rooms, solve with friends, and make every breakthrough count.',
}

export default function RootLayout({children}: { children: ReactNode }) {
    return (
        <html lang="en">
        <body style={{fontFamily: 'Inter, Arial, sans-serif'}}>
            <WebShell>{children}</WebShell>
        </body>
        </html>
    )
}
