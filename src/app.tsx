import { CheckIcon, DownloadSimpleIcon, GitBranchIcon, HeartIcon } from "@phosphor-icons/react"
import { useEffect, useState } from "react"

import { Footer } from "@/components/footer"
import { LocaleDropdown } from "@/components/locale-switcher"
import { Navbar } from "@/components/navbar"
import { ThemeToggle } from "@/components/theme-toggle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import { LocaleProvider } from "@/lib/locale"
import { COPY, KOFI, REPO } from "./content"

type Lang = keyof typeof COPY
const LANGS: Lang[] = ["en", "de"]
const KEY = "relay.site.language"

function initialLanguage(): Lang {
  try {
    const stored = localStorage.getItem(KEY)
    if (stored === "en" || stored === "de") return stored
  } catch {
    /* privater Modus */
  }
  return navigator.language.toLowerCase().startsWith("de") ? "de" : "en"
}

/** Ein Bild je Design: das passende bleibt sichtbar */
function Shot({ name, alt, className }: { name: string; alt: string; className?: string }) {
  return (
    <>
      <img src={`./img/${name}-light.png`} alt={alt} className={`dark:hidden ${className ?? ""}`} />
      <img src={`./img/${name}-dark.png`} alt={alt} className={`hidden dark:block ${className ?? ""}`} />
    </>
  )
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-16 border-t py-16">
      <h2 className="mb-8 font-mono text-sm tracking-(--tracking-label) text-primary uppercase">
        [{title}]
      </h2>
      {children}
    </section>
  )
}

export function App() {
  const [lang, setLang] = useState<Lang>(initialLanguage)
  const c = COPY[lang]
  useEffect(() => {
    document.documentElement.lang = lang
    try {
      localStorage.setItem(KEY, lang)
    } catch {
      /* privater Modus */
    }
  }, [lang])

  return (
    <LocaleProvider locale={lang}>
      <Navbar
        sticky
        brand={
          <>
            <img src="./icon.png" alt="" className="size-5" /> discord-audio-relay
          </>
        }
        brandHref="#top"
        items={[
          { label: c.nav.features, href: "#features" },
          { label: c.nav.soundboard, href: "#soundboard" },
          { label: c.nav.start, href: "#start" },
          { label: c.nav.status, href: "#status" },
        ]}
        actions={
          <>
            <Button size="sm" render={<a href={KOFI} target="_blank" rel="noreferrer" />}>
              <HeartIcon weight="fill" /> {c.nav.support}
            </Button>
            <LocaleDropdown locales={LANGS} value={lang} onValueChange={(l) => setLang(l as Lang)} variant="ghost" />
            <ThemeToggle variant="ghost" />
          </>
        }
      />
      <main id="top" className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        <section className="grid items-center gap-10 py-16 md:grid-cols-[1.1fr_1fr] md:py-24">
          <div className="space-y-6">
            <Badge variant="outline" className="font-mono">{c.hero.eyebrow}</Badge>
            <h1 className="text-4xl font-semibold tracking-(--tracking-title) text-balance sm:text-5xl">{c.hero.title}</h1>
            <p className="max-w-xl text-lg text-muted-foreground">{c.hero.text}</p>
            <div className="flex flex-wrap gap-3">
              <Button size="lg" render={<a href={`${REPO}/releases`} />}>
                <DownloadSimpleIcon /> {c.hero.download}
              </Button>
              <Button size="lg" variant="outline" render={<a href={REPO} />}>
                <GitBranchIcon /> {c.hero.source}
              </Button>
            </div>
            <p className="font-mono text-xs text-muted-foreground">{c.hero.note}</p>
          </div>
          <div className="mx-auto w-full max-w-md border bg-card p-2">
            <Shot name="player" alt={c.appAlt} className="w-full" />
          </div>
        </section>

        <Section id="features" title={c.features.title}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {c.features.items.map((item) => (
              <Card key={item.title}>
                <CardHeader>
                  <CardTitle>{item.title}</CardTitle>
                  <CardDescription>{item.text}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </Section>

        <Section id="soundboard" title={c.board.title}>
          <div className="grid items-center gap-10 md:grid-cols-2">
            <div className="space-y-6">
              <p className="max-w-lg text-muted-foreground">{c.board.text}</p>
              <ul className="space-y-4">
                {c.board.items.map((item) => (
                  <li key={item.title} className="border-l-2 border-primary pl-4">
                    <p className="font-medium">{item.title}</p>
                    <p className="text-sm text-muted-foreground">{item.text}</p>
                  </li>
                ))}
              </ul>
            </div>
            <div className="border bg-card p-2">
              <Shot name="board" alt={c.board.alt} className="w-full" />
            </div>
          </div>
        </Section>

        <Section id="start" title={c.start.title}>
          <p className="mb-8 max-w-2xl text-muted-foreground">{c.start.text}</p>
          <div className="mb-6 border-l-2 border-primary pl-4">
            <p className="font-medium">{c.start.common.title}</p>
            <p className="max-w-3xl text-sm text-muted-foreground">{c.start.common.text}</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {c.start.ways.map((way) => (
              <Card key={way.title} className="h-full">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    {way.title}
                    <Badge variant="outline" className="font-mono">{way.badge}</Badge>
                  </CardTitle>
                  <CardDescription>{way.text}</CardDescription>
                </CardHeader>
                <div className="space-y-5 px-4 pb-4">
                  <ul className="space-y-1.5 text-sm">
                    {way.pros.map((pro) => (
                      <li key={pro} className="flex gap-2">
                        <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" /> {pro}
                      </li>
                    ))}
                  </ul>
                  <ol className="space-y-2 text-sm text-muted-foreground">
                    {way.steps.map((step, i) => (
                      <li key={step} className="flex gap-3">
                        <span className="font-mono text-xs text-primary">0{i + 1}</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                  {way.code && (
                    <CodeBlock>
                      <CodeBlockHeader>
                        <CodeBlockTitle>{way.code.title}</CodeBlockTitle>
                        <CodeBlockActions>
                          <CodeBlockCopyButton value={way.code.body} />
                        </CodeBlockActions>
                      </CodeBlockHeader>
                      <CodeBlockContent>{way.code.body}</CodeBlockContent>
                    </CodeBlock>
                  )}
                  {way.note && <p className="text-xs text-muted-foreground">{way.note}</p>}
                </div>
              </Card>
            ))}
          </div>
          <div className="mt-6 border-l-2 border-primary pl-4">
            <p className="font-medium">{c.start.pairTitle}</p>
            <p className="max-w-3xl text-sm text-muted-foreground">{c.start.pairText}</p>
          </div>
        </Section>

        <Section id="status" title={c.status.title}>
          <ul className="max-w-3xl space-y-3 text-sm text-muted-foreground">
            {c.status.items.map((item) => (
              <li key={item} className="border-l-2 pl-4">{item}</li>
            ))}
          </ul>
        </Section>

        <Section id="legal" title={c.legal.title}>
          <ul className="max-w-3xl space-y-3 text-sm text-muted-foreground">
            {c.legal.items.map((item) => (
              <li key={item} className="border-l-2 pl-4">{item}</li>
            ))}
          </ul>
        </Section>

        <Section id="support" title={c.support.title}>
          <div className="flex flex-col items-start gap-5 border p-6 sm:p-8">
            <p className="max-w-2xl text-lg">{c.support.text}</p>
            <Button size="lg" render={<a href={KOFI} target="_blank" rel="noreferrer" />}>
              <HeartIcon weight="fill" /> {c.support.button}
            </Button>
            <p className="font-mono text-xs text-muted-foreground">{c.support.note}</p>
          </div>
        </Section>
      </main>
      <Footer
        brand="discord-audio-relay"
        description={c.footer.description}
        legal={[
          { label: "Source", href: REPO },
          { label: "Releases", href: `${REPO}/releases` },
          { label: "README", href: `${REPO}#readme` },
          { label: "Ko-fi", href: KOFI },
          { label: c.legal.title, href: "#legal" },
        ]}
        copyright={`${c.footer.license} · © aytef`}
      />
    </LocaleProvider>
  )
}
