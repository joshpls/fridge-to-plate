import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallGuideType = 'ios-safari' | 'ios-other' | 'firefox-android' | 'generic';

interface PwaContextValue {
    canShowInstallSection: boolean;
    hasNativePrompt: boolean;
    isInstalled: boolean;
    isMobile: boolean;
    guideType: InstallGuideType;
    showInstructions: boolean;
    setShowInstructions: (open: boolean) => void;
    triggerInstall: () => Promise<void>;
}

const PwaContext = createContext<PwaContextValue | undefined>(undefined);

function isMobileDevice(): boolean {
    if (typeof window === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const mobileUa = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua);
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    return mobileUa || (coarsePointer && window.innerWidth <= 900);
}

function isStandaloneApp(): boolean {
    if (typeof window === 'undefined') return false;
    const nav = navigator as Navigator & { standalone?: boolean };
    return (
        window.matchMedia?.('(display-mode: standalone)').matches ||
        window.matchMedia?.('(display-mode: fullscreen)').matches ||
        nav.standalone === true
    );
}

function getInstallGuideType(): InstallGuideType {
    if (typeof window === 'undefined') return 'generic';
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    if (isIOS) {
        const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
        return isSafari ? 'ios-safari' : 'ios-other';
    }
    if (/Android/i.test(ua) && /Firefox/i.test(ua)) {
        return 'firefox-android';
    }
    return 'generic';
}

export const PwaProvider = ({ children }: { children: React.ReactNode }) => {
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
    const [isMobile, setIsMobile] = useState<boolean>(() => isMobileDevice());
    const [isInstalled, setIsInstalled] = useState<boolean>(() => isStandaloneApp());
    const [showInstructions, setShowInstructions] = useState(false);

    useEffect(() => {
        const updateEnvironment = () => {
            setIsMobile(isMobileDevice());
            setIsInstalled(isStandaloneApp());
        };

        const onBeforeInstallPrompt = (e: Event) => {
            e.preventDefault();
            setDeferredPrompt(e as BeforeInstallPromptEvent);
        };

        const onAppInstalled = () => {
            setIsInstalled(true);
            setDeferredPrompt(null);
            setShowInstructions(false);
        };

        window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
        window.addEventListener('appinstalled', onAppInstalled);
        window.addEventListener('resize', updateEnvironment);

        return () => {
            window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
            window.removeEventListener('appinstalled', onAppInstalled);
            window.removeEventListener('resize', updateEnvironment);
        };
    }, []);

    const triggerInstall = useCallback(async () => {
        if (deferredPrompt) {
            await deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                setDeferredPrompt(null);
            }
            return;
        }
        setShowInstructions(true);
    }, [deferredPrompt]);

    const guideType = getInstallGuideType();
    const canShowInstallSection = isMobile && !isInstalled;

    return (
        <PwaContext.Provider
            value={{
                canShowInstallSection,
                hasNativePrompt: Boolean(deferredPrompt),
                isInstalled,
                isMobile,
                guideType,
                showInstructions,
                setShowInstructions,
                triggerInstall,
            }}
        >
            {children}
        </PwaContext.Provider>
    );
};

export const usePwa = () => {
    const context = useContext(PwaContext);
    if (!context) {
        throw new Error('usePwa must be used within a PwaProvider');
    }
    return context;
};
