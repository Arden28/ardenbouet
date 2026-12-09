import * as React from 'react';
import { Html, Head, Body, Container, Section, Heading, Text, Button, Link, Hr, Preview, Img } from '@react-email/components';

const ACCENT = '#1a8917';
const DARK = '#242424';
const MUTED = '#6b6b6b';
const FAINT = '#f2f2f2';
const SERIF = "Georgia, Cambria, 'Times New Roman', serif";
const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";

type Locale = 'en' | 'fr';
const COPY = {
  en: {
    footer: 'You are receiving this because you subscribed on arden-bouet.me.',
    unsubscribe: 'Unsubscribe',
    confirmTitle: 'Confirm your subscription',
    confirmBody: 'Thanks for subscribing! Confirm your email to get new stories in your inbox as soon as they are published.',
    confirmCta: 'Confirm subscription',
    confirmIgnore: 'If you didn’t request this, you can ignore this email.',
    newStory: 'New story · {n} min read',
    read: 'Read the story',
  },
  fr: {
    footer: 'Vous recevez cet e-mail car vous vous êtes abonné sur arden-bouet.me.',
    unsubscribe: 'Se désabonner',
    confirmTitle: 'Confirmez votre abonnement',
    confirmBody: 'Merci de votre abonnement ! Confirmez votre adresse pour recevoir les nouveaux articles dès leur publication.',
    confirmCta: 'Confirmer l’abonnement',
    confirmIgnore: 'Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail.',
    newStory: 'Nouvel article · {n} min de lecture',
    read: 'Lire l’article',
  },
} satisfies Record<Locale, Record<string, string>>;

function Shell({ preview, children, unsubscribeUrl, locale = 'en' }: { preview: string; children: React.ReactNode; unsubscribeUrl?: string; locale?: Locale }) {
  const c = COPY[locale];
  return (
    <Html lang={locale}>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: FAINT, margin: 0, padding: 0, fontFamily: SANS }}>
        <Container style={{ maxWidth: 600, margin: '0 auto', padding: '32px 16px' }}>
          <Section style={{ backgroundColor: '#fff', padding: '32px', borderRadius: 8 }}>
            <Text style={{ fontFamily: SERIF, fontSize: 20, fontWeight: 700, color: DARK, margin: '0 0 24px' }}>
              Arden BOUET
            </Text>
            {children}
          </Section>
          <Text style={{ color: MUTED, fontSize: 12, textAlign: 'center' as const, margin: '16px 0 0' }}>
            {c.footer}
            {unsubscribeUrl && (
              <>
                {' '}
                <Link href={unsubscribeUrl} style={{ color: MUTED, textDecoration: 'underline' }}>{c.unsubscribe}</Link>
              </>
            )}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

export function ConfirmSubscriptionEmail({ confirmUrl, locale = 'en' }: { confirmUrl: string; locale?: Locale }) {
  const c = COPY[locale];
  return (
    <Shell preview={c.confirmTitle} locale={locale}>
      <Heading style={{ fontFamily: SERIF, fontSize: 26, color: DARK, margin: '0 0 12px' }}>{c.confirmTitle}</Heading>
      <Text style={{ fontSize: 16, lineHeight: 1.6, color: DARK }}>{c.confirmBody}</Text>
      <Button href={confirmUrl} style={{ backgroundColor: ACCENT, color: '#fff', borderRadius: 999, padding: '12px 22px', fontSize: 15 }}>
        {c.confirmCta}
      </Button>
      <Text style={{ fontSize: 13, color: MUTED, marginTop: 24 }}>{c.confirmIgnore}</Text>
    </Shell>
  );
}

export function NewPostEmail(props: {
  title: string;
  subtitle: string;
  coverUrl?: string | null;
  url: string;
  readingMinutes: number;
  unsubscribeUrl: string;
  locale?: Locale;
  /** The story's own language, when it differs from the email's (an untranslated story). */
  textLang?: string;
}) {
  const locale = props.locale ?? 'en';
  const c = COPY[locale];
  return (
    <Shell preview={props.subtitle || props.title} unsubscribeUrl={props.unsubscribeUrl} locale={locale}>
      <Text style={{ fontSize: 13, color: MUTED, margin: '0 0 8px' }}>{c.newStory.replace('{n}', String(props.readingMinutes))}</Text>
      {props.coverUrl && <Img src={props.coverUrl} alt="" width="536" style={{ width: '100%', borderRadius: 4, margin: '0 0 20px' }} />}
      <Heading lang={props.textLang} style={{ fontFamily: SERIF, fontSize: 28, lineHeight: 1.2, color: DARK, margin: '0 0 10px' }}>{props.title}</Heading>
      {props.subtitle && <Text lang={props.textLang} style={{ fontFamily: SERIF, fontSize: 18, lineHeight: 1.5, color: MUTED, margin: '0 0 24px' }}>{props.subtitle}</Text>}
      <Button href={props.url} style={{ backgroundColor: DARK, color: '#fff', borderRadius: 999, padding: '12px 22px', fontSize: 15 }}>
        {c.read}
      </Button>
      <Hr style={{ borderColor: FAINT, margin: '28px 0 0' }} />
    </Shell>
  );
}
