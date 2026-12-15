/** @type {import('tailwindcss').Config} */
module.exports = {
    content: ['../index.html', '../assets/app.js'],
    theme: {
        extend: {
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
                mono: ['JetBrains Mono', 'monospace'],
            },
            colors: {
                oled: '#000000',
                surface: '#0A0A0A',
                panel: '#121212',
                borderDark: '#222222',
                emeraldNeon: '#00FF66',
                emeraldDim: 'rgba(0, 255, 102, 0.12)',
            },
        },
    },
};
