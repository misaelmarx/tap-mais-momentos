import './styles.css'

export const metadata = {
  title: {default: 'Tap+ Momentos', template: '%s · Tap+ Momentos'},
  description: 'Envie as fotos do evento e acompanhe os momentos no telão.',
  robots: {index: false, follow: false},
  icons: {icon: {url: '/brand/tap-plus.svg', type: 'image/svg+xml', sizes: 'any'}},
}

export default function RootLayout({children}) {
  return <html lang="pt-BR"><body>{children}</body></html>
}
