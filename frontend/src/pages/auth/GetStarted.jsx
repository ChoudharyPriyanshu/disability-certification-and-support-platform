import { Link } from 'react-router-dom'
import AuthLayout from '../../layouts/AuthLayout'
import { User, Building2, ArrowRight } from 'lucide-react'

const ACCOUNT_OPTIONS = [
    {
        to: '/register',
        icon: User,
        title: 'Register as an Applicant',
        badge: 'Citizen (PwD)',
        description: 'Apply for your digital disability certificate, track application status, and access government schemes & assistive equipment.',
        accentBg: 'var(--color-green-50)',
        accentBorder: 'var(--color-green-200)',
        accentColor: 'var(--color-green-700)',
    },
    {
        to: '/register/authority',
        icon: Building2,
        title: 'Register as a Hospital',
        badge: 'Medical Authority',
        description: 'Register your hospital or medical authority to review applications, assign doctors, and issue verified disability certificates.',
        accentBg: '#eff6ff',
        accentBorder: '#bfdbfe',
        accentColor: '#1e3a5f',
    },
]

const GetStarted = () => {
    return (
        <AuthLayout
            title="Get started"
            subtitle="Choose how you would like to create your SAKSHAM account"
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {ACCOUNT_OPTIONS.map((option) => {
                    const Icon = option.icon
                    return (
                        <Link
                            key={option.to}
                            to={option.to}
                            style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: '16px',
                                padding: '20px',
                                borderRadius: '12px',
                                background: 'var(--surface-primary, #ffffff)',
                                border: '1.5px solid var(--border-color)',
                                textDecoration: 'none',
                                color: 'inherit',
                                transition: 'border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.borderColor = option.accentColor
                                e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,0.06)'
                                e.currentTarget.style.transform = 'translateY(-2px)'
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.borderColor = 'var(--border-color)'
                                e.currentTarget.style.boxShadow = 'none'
                                e.currentTarget.style.transform = 'none'
                            }}
                        >
                            <div style={{
                                width: '44px',
                                height: '44px',
                                borderRadius: '10px',
                                background: option.accentBg,
                                border: `1px solid ${option.accentBorder}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                marginTop: '2px',
                            }}>
                                <Icon size={22} color={option.accentColor} />
                            </div>

                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
                                    <span style={{
                                        fontSize: '11px',
                                        fontWeight: 700,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.06em',
                                        color: option.accentColor,
                                    }}>
                                        {option.badge}
                                    </span>
                                    <ArrowRight size={16} color="var(--color-slate-400)" />
                                </div>
                                <div style={{
                                    fontFamily: 'var(--font-serif)',
                                    fontSize: '1.0625rem',
                                    fontWeight: 700,
                                    color: 'var(--color-slate-900)',
                                    marginBottom: '6px',
                                }}>
                                    {option.title}
                                </div>
                                <p style={{
                                    fontSize: '13.5px',
                                    color: 'var(--color-slate-500)',
                                    lineHeight: 1.55,
                                    margin: 0,
                                }}>
                                    {option.description}
                                </p>
                            </div>
                        </Link>
                    )
                })}
            </div>

            <p style={{ textAlign: 'center', marginTop: '24px', fontSize: '14px', color: 'var(--color-slate-500)' }}>
                Already have an account?{' '}
                <Link to="/login" style={{ color: 'var(--color-green-700)', fontWeight: 600, textDecoration: 'none' }}>
                    Sign in
                </Link>
            </p>
        </AuthLayout>
    )
}

export default GetStarted
