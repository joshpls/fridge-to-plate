// src/pages/Profile.tsx
import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { usePwa } from '../context/PwaContext';
import { toast } from 'react-hot-toast';
import { User, Moon, Flame, KeyRound, Volume2, Scale, Download, Share, X } from 'lucide-react';
import { API_BASE } from '../utils/apiConfig';
import { fetchWithAuth } from '../utils/apiClient';

const INSTALL_GUIDE_COPY = {
    'ios-safari': {
        title: 'Install on iPhone (Safari)',
        steps: [
            'Tap the Share button at the bottom of Safari.',
            'Scroll down and tap Add to Home Screen.',
            'Tap Add in the top-right corner to confirm.',
        ],
    },
    'ios-other': {
        title: 'Install on iPhone',
        steps: [
            'Open the browser Share / menu options.',
            'Tap Add to Home Screen (if unavailable, open this page in Safari first).',
        ],
    },
    'firefox-android': {
        title: 'Install on Android (Firefox)',
        steps: [
            'Open the Firefox menu (⋮ or bottom menu).',
            'Tap Install or Add to Home Screen.',
        ],
    },
    generic: {
        title: 'Install Fridge 2 Plate',
        steps: [
            'Open your browser menu.',
            'Select Install app or Add to Home Screen.',
        ],
    },
} as const;

const Profile = () => {
    const { user, updateUserParams } = useAuth();
    const {
        canShowInstallSection,
        hasNativePrompt,
        guideType,
        showInstructions,
        setShowInstructions,
        triggerInstall,
    } = usePwa();

    // States for different sections
    const [loadingProfile, setLoadingProfile] = useState(false);
    const [loadingPrefs, setLoadingPrefs] = useState(false);
    const [loadingSecurity, setLoadingSecurity] = useState(false);

    // Form Data States
    const [profileData, setProfileData] = useState({ firstName: '', lastName: '', alias: '' });
    const [prefsData, setPrefsData] = useState({ darkMode: false, cookMode: true, ttsVoice: 'female', autoTTS: false, unitPreference: 'original' });
    const [securityData, setSecurityData] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });

    // Initialize from Context
    useEffect(() => {
        if (user) {
            setProfileData({
                firstName: user.firstName || '',
                lastName: user.lastName || '',
                alias: user.alias || ''
            });
            
            if (user.preferences) {
                const p = typeof user.preferences === 'string' ? JSON.parse(user.preferences) : user.preferences;
                setPrefsData({
                    darkMode: p.darkMode || false,
                    cookMode: p.cookMode ?? true,
                    ttsVoice: p.ttsVoice || 'female',
                    autoTTS: p.autoTTS || false,
                    unitPreference: p.unitPreference || 'original'
                });
            }
        }
    }, [user]);

    // --- Identity Submission ---
    const handleProfileSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoadingProfile(true);
        try {
            const res = await fetchWithAuth(`${API_BASE}/auth/profile`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(profileData)
            });
            const result = await res.json();
            if (result.status === 'success') {
                toast.success('Profile updated successfully!');
                updateUserParams(profileData); 
            } else throw new Error(result.message);
        } catch (error: any) {
            toast.error(error.message || 'Failed to update profile');
        } finally {
            setLoadingProfile(false);
        }
    };

    // --- Preferences Submission ---
    const handlePrefsSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoadingPrefs(true);
        try {
            const res = await fetchWithAuth(`${API_BASE}/auth/profile`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ preferences: prefsData })
            });
            const result = await res.json();
            if (result.status === 'success') {
                toast.success('Preferences saved!');
                updateUserParams({ preferences: prefsData }); 
            } else throw new Error(result.message);
        } catch (error: any) {
            toast.error(error.message || 'Failed to update preferences');
        } finally {
            setLoadingPrefs(false);
        }
    };

    // --- Security Submission ---
    const handleSecuritySubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (securityData.newPassword !== securityData.confirmPassword) {
            return toast.error("New passwords do not match!");
        }

        setLoadingSecurity(true);
        try {
            const res = await fetchWithAuth(`${API_BASE}/auth/password`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    currentPassword: securityData.currentPassword, 
                    newPassword: securityData.newPassword 
                })
            });
            const result = await res.json();
            if (result.status === 'success') {
                toast.success('Password updated successfully!');
                setSecurityData({ currentPassword: '', newPassword: '', confirmPassword: '' });
            } else throw new Error(result.message);
        } catch (error: any) {
            toast.error(error.message || 'Failed to change password');
        } finally {
            setLoadingSecurity(false);
        }
    };

    // Reusable Toggle Component
    const Toggle = ({ checked, onChange }: { checked: boolean, onChange: (c: boolean) => void }) => (
        <button 
            type="button" 
            onClick={() => onChange(!checked)}
            className={`w-12 h-6 rounded-full transition-colors relative flex items-center px-1 shrink-0 ${checked ? 'bg-orange-400 dark:bg-orange-500' : 'bg-gray-800 dark:bg-gray-500'}`}
        >
            <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-6' : 'translate-x-0'}`} />
        </button>
    );

    const activeGuide = INSTALL_GUIDE_COPY[guideType];

    return (
        <div className="max-w-4xl mx-auto p-4 sm:p-6 pb-24">
            <header className="mb-10 border-b border-gray-100 dark:border-gray-800/50 pb-8">
                <h1 className="text-4xl font-black text-gray-900 dark:text-white tracking-tight">Settings</h1>
                <p className="text-gray-500 dark:text-gray-400 mt-2 font-medium">Manage your identity, preferences, and security.</p>
            </header>

            <div className="space-y-8">
                
                {/* MOBILE-ONLY INSTALL APP CARD */}
                {canShowInstallSection && (
                    <section className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800/50 rounded-3xl p-6 sm:p-8 shadow-sm">
                        <div className="flex items-center gap-3 mb-6 border-b border-gray-50 dark:border-gray-800/50 pb-4">
                            <div className="bg-orange-50 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400 p-2 rounded-xl">
                                <Download size={20} />
                            </div>
                            <h2 className="text-xl font-black text-gray-900 dark:text-white">Install App</h2>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-gray-50 dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-800/50">
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white">Get Fridge 2 Plate on your home screen</h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400 font-medium mt-1">
                                    {hasNativePrompt
                                        ? 'Install for faster access and a full-screen cooking experience.'
                                        : 'Add the app directly from your mobile browser in a couple of taps.'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={triggerInstall}
                                className="bg-gray-900 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-orange-600 transition-all active:scale-95 text-sm shrink-0 flex items-center justify-center gap-2"
                            >
                                <Download size={16} />
                                {hasNativePrompt ? 'Install App' : 'How to Install'}
                            </button>
                        </div>
                    </section>
                )}

                {/* IDENTITY CARD */}
                <section className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800/50 rounded-3xl p-6 sm:p-8 shadow-sm">
                    <div className="flex items-center gap-3 mb-6 border-b border-gray-50 pb-4">
                        <div className="bg-blue-50 text-blue-600 p-2 rounded-xl"><User size={20} /></div>
                        <h2 className="text-xl font-black text-gray-900 dark:text-white">Public Profile</h2>
                    </div>

                    <form onSubmit={handleProfileSubmit} className="space-y-6">
                        <div>
                            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Account Email</label>
                            <input type="text" disabled value={user?.email || ''} className="w-full px-4 py-3 bg-gray-50 dark:bg-gray-800 border border-gray-100 dark:border-gray-800/50 rounded-xl text-gray-500 dark:text-gray-400 font-medium cursor-not-allowed" />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">First Name</label>
                                <input type="text" value={profileData.firstName} onChange={e => setProfileData({...profileData, firstName: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl focus:border-orange-500 outline-none transition-all font-medium" />
                            </div>
                            <div>
                                <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Last Name</label>
                                <input type="text" value={profileData.lastName} onChange={e => setProfileData({...profileData, lastName: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl focus:border-orange-500 outline-none transition-all font-medium" />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Display Name (Alias)</label>
                            <input type="text" placeholder="Overrides your real name publicly" value={profileData.alias} onChange={e => setProfileData({...profileData, alias: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl focus:border-orange-500 outline-none transition-all font-medium" />
                            <p className="text-xs text-gray-400 mt-2 font-medium">If set, this is what other users will see on your comments and authored recipes.</p>
                        </div>

                        <div className="flex justify-end pt-2">
                            <button type="submit" disabled={loadingProfile} className="bg-gray-900 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-orange-600 transition-all active:scale-95 disabled:opacity-50 text-sm">
                                {loadingProfile ? 'Saving...' : 'Save Profile'}
                            </button>
                        </div>
                    </form>
                </section>

                {/* PREFERENCES CARD */}
                <section className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800/50 rounded-3xl p-6 sm:p-8 shadow-sm">
                    <div className="flex items-center gap-3 mb-6 border-b border-gray-50 pb-4">
                        <div className="bg-purple-50 text-purple-600 p-2 rounded-xl"><Moon size={20} /></div>
                        <h2 className="text-xl font-black text-gray-900 dark:text-white">App Preferences</h2>
                    </div>

                    <form onSubmit={handlePrefsSubmit} className="space-y-6">
                        
                        <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-800/50">
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2"><Moon size={16} className="text-gray-400"/> Dark Mode</h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400 font-medium mt-1">Easier on the eyes for late-night meal prep.</p>
                            </div>
                            <Toggle checked={prefsData.darkMode} onChange={(val) => setPrefsData({...prefsData, darkMode: val})} />
                        </div>

                        <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-800/50">
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2"><Flame size={16} className="text-orange-500"/> Cook Mode (Wake Lock)</h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400 font-medium mt-1">Automatically prevents your screen from sleeping while viewing a recipe.</p>
                            </div>
                            <Toggle checked={prefsData.cookMode} onChange={(val) => setPrefsData({...prefsData, cookMode: val})} />
                        </div>

                        <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-800/50">
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2"><Volume2 size={16} className="text-blue-500"/> Auto-Read Steps (TTS)</h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400 font-medium mt-1">Automatically read instructions aloud when navigating steps in Cook Mode.</p>
                            </div>
                            <Toggle checked={prefsData.autoTTS} onChange={(val) => setPrefsData({...prefsData, autoTTS: val})} />
                        </div>

                        <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-100 dark:border-gray-800 opacity-50 cursor-not-allowed select-none">
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
                                    <User size={16} className="text-gray-400 dark:text-gray-500" /> Assistant Voice
                                </h3>
                                <p className="text-sm text-gray-500 font-medium">Choose your preferred voice for Cook Mode (if applicable).</p>
                            </div>
                            <select
                                value={prefsData.ttsVoice}
                                onChange={(e) => setPrefsData({ ...prefsData, ttsVoice: e.target.value })}
                                className="px-4 py-2.5 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl font-bold outline-none text-gray-400 dark:text-gray-500 cursor-not-allowed"
                                disabled
                            >
                                <option value="female">Female</option>
                                <option value="male">Male</option>
                            </select>
                        </div>

                        <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-100 dark:border-gray-800">
                            <div>
                                <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2"><Scale size={16} className="text-orange-500"/> Default Unit System</h3>
                                <p className="text-sm text-gray-500 dark:text-gray-400 font-medium mt-1">Choose how measurement units display automatically on recipes.</p>
                            </div>
                            <select
                                value={prefsData.unitPreference}
                                onChange={(e) => setPrefsData({ ...prefsData, unitPreference: e.target.value })}
                                className="px-4 py-2.5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl font-bold outline-none focus:border-orange-500 text-gray-700 dark:text-gray-300 cursor-pointer"
                            >
                                <option value="original">Original</option>
                                <option value="metric">Metric</option>
                                <option value="us_customary">US Customary</option>
                            </select>
                        </div>

                        <div className="flex justify-end pt-2">
                            <button type="submit" disabled={loadingPrefs} className="bg-gray-900 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-orange-600 transition-all active:scale-95 disabled:opacity-50 text-sm">
                                {loadingPrefs ? 'Saving...' : 'Save Preferences'}
                            </button>
                        </div>
                    </form>
                </section>

                {/* SECURITY CARD */}
                <section className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800/50 rounded-3xl p-6 sm:p-8 shadow-sm">
                    <div className="flex items-center gap-3 mb-6 border-b border-gray-50 pb-4">
                        <div className="bg-green-50 text-green-600 p-2 rounded-xl"><KeyRound size={20} /></div>
                        <h2 className="text-xl font-black text-gray-900 dark:text-white">Security</h2>
                    </div>

                    <form onSubmit={handleSecuritySubmit} className="space-y-6">
                        <div>
                            <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Current Password</label>
                            <input type="password" required value={securityData.currentPassword} onChange={e => setSecurityData({...securityData, currentPassword: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl focus:border-green-500 outline-none transition-all font-medium" />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">New Password</label>
                                <input type="password" required minLength={6} value={securityData.newPassword} onChange={e => setSecurityData({...securityData, newPassword: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl focus:border-green-500 outline-none transition-all font-medium" />
                            </div>
                            <div>
                                <label className="block text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Confirm New Password</label>
                                <input type="password" required minLength={6} value={securityData.confirmPassword} onChange={e => setSecurityData({...securityData, confirmPassword: e.target.value})} className="w-full px-4 py-3 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl focus:border-green-500 outline-none transition-all font-medium" />
                            </div>
                        </div>

                        <div className="flex justify-end pt-2">
                            <button type="submit" disabled={loadingSecurity} className="bg-gray-900 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-green-600 transition-all active:scale-95 disabled:opacity-50 text-sm">
                                {loadingSecurity ? 'Updating...' : 'Update Password'}
                            </button>
                        </div>
                    </form>
                </section>

            </div>

            {/* INSTALL INSTRUCTIONS MODAL (iOS / Firefox / Fallback) */}
            {showInstructions && (
                <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-3xl p-6 shadow-xl">
                        <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center gap-3">
                                <div className="bg-orange-50 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400 p-2 rounded-xl">
                                    {guideType === 'ios-safari' ? <Share size={18} /> : <Download size={18} />}
                                </div>
                                <h3 className="text-lg font-black text-gray-900 dark:text-white">{activeGuide.title}</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowInstructions(false)}
                                className="p-2 rounded-xl text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                                aria-label="Close"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <ol className="space-y-3 my-4">
                            {activeGuide.steps.map((step, idx) => (
                                <li
                                    key={idx}
                                    className="flex items-start gap-3 p-3 bg-gray-50 dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-800/50 text-sm font-medium text-gray-700 dark:text-gray-200"
                                >
                                    <span className="w-6 h-6 rounded-full bg-orange-500 text-white text-xs font-black flex items-center justify-center shrink-0">
                                        {idx + 1}
                                    </span>
                                    <span>{step}</span>
                                </li>
                            ))}
                        </ol>

                        <button
                            type="button"
                            onClick={() => setShowInstructions(false)}
                            className="w-full mt-2 bg-gray-900 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-orange-600 transition-all active:scale-95 text-sm"
                        >
                            Got it
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Profile;
