"use client";

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Shield } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';

const inlineLinkStyle: React.CSSProperties = {
  color: 'var(--text-primary)',
  textDecoration: 'underline',
  textUnderlineOffset: '3px',
  fontWeight: 500,
};

export default function PrivacyContent() {
  const { language } = useLanguage();
  const isZh = language === 'zh-CN';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg)', color: 'var(--text-primary)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: '800px', margin: '0 auto', padding: 'clamp(32px, 6vw, 64px) clamp(16px, 4vw, 24px)' }}>
        <Link href="/" className="back-link">
          <ArrowLeft size={16} /> {isZh ? '返回首页' : 'Back to Home'}
        </Link>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '32px' }}>
          <div style={{ padding: '12px', background: 'var(--surface)', borderRadius: '12px', border: '1px solid var(--surface-border)', flexShrink: 0 }}>
            <Shield size={32} color="currentColor" />
          </div>
          <h1 style={{ fontSize: 'clamp(1.75rem, 5vw, 2.5rem)', fontWeight: 700, margin: 0, letterSpacing: '-0.02em' }}>
            {isZh ? '隐私政策' : 'Privacy Policy'}
          </h1>
        </div>

        <p style={{ color: 'var(--text-secondary)', marginBottom: '48px' }}>
          {isZh ? '最后修订：2026 年 12 月' : 'Last revised: December 2026'}
        </p>

        {isZh ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', lineHeight: 1.7 }}>
            <section>
              <p style={{ color: 'var(--text-primary)' }}>
                本政策说明托管的 Panic Design 服务如何处理账户信息、实验流量以及可选 AI 功能所使用的数据。
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>1. 账户与服务数据</h2>
              <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
                <li style={{ marginBottom: '8px' }}>
                  <strong>登录：</strong>GitHub OAuth 提供用于身份认证和账户管理的账户信息，包括你的 GitHub ID、用户名、邮箱地址和头像。会话 Cookie 与验证 Cookie 用于支持登录与防机器人校验。
                </li>
                <li style={{ marginBottom: '8px' }}>
                  <strong>滥用防护：</strong>我们使用请求元数据（可能包含 IP 地址与请求频率）来校验访问权限并执行速率限制。Cloudflare Turnstile 会处理浏览器与网络信号。请参阅{' '}
                  <a href="https://www.cloudflare.com/en-gb/turnstile-privacy-policy/" target="_blank" rel="noopener noreferrer" style={inlineLinkStyle}>
                    Turnstile 隐私政策
                  </a>
                  。
                </li>
                <li style={{ marginBottom: '8px' }}>
                  <strong>实验记录：</strong>我们存储令牌与配额记录以管理访问权限。审计事件可能包含内部账户 ID、目标 URL、令牌 ID 或标识提示、Ray ID、边缘位置、执行时间、故障类型、HTTP 状态码与耗时。请避免在 URL 中包含凭据或个人信息。
                </li>
              </ul>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>2. 实验流量与 AI 功能</h2>
              <p style={{ color: 'var(--text-primary)' }}>
                当实验转发请求时，获授权的目标服务将收到请求路径、转发的请求头以及向上游发送的任何请求体。网关会在转发前清除用于本次实验的 Panic Design 凭据。视目标服务的托管方式而定，Cloudflare 可能会附加或重写网络请求头（包括与 IP 相关的请求头）。网关仅在内部使用 Cloudflare 请求元数据执行策略匹配和遥测记录。
              </p>
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>
                当你使用 AI 自动填充（AI AutoFill）或 AI 假设推演（AI What-if）时，Cloudflare Workers AI 会处理你的指令，以及自动填充所需的当前表单状态或假设推演所需的基线实验遥测数据。请勿在提示词或实验输入中包含凭据或敏感信息。请参阅{' '}
                <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/" target="_blank" rel="noopener noreferrer" style={inlineLinkStyle}>
                  Cloudflare Workers AI 数据使用说明
                </a>
                。
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>3. 数据留存与账户删除</h2>
              <p style={{ color: 'var(--text-primary)' }}>
                网关对实验审计日志的<strong>目标留存期为 180 天</strong>。定时清理任务会按批次处理过期记录，因此在处理积压任务期间，部分记录可能会留存更长时间。定时任务会保留无法解析时间戳的记录。
              </p>
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>
                删除账户将移除或替换当前账户记录中的 GitHub 个人资料字段，撤销开发者 API 密钥，并将活跃的实验令牌标记为已撤销。网关请求会通过有时限缓存检查令牌撤销状态。账户记录仍会保留其内部 ID；既有审计记录将继续关联到该 ID，并按审计日志留存流程处理。
              </p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>4. 隐私咨询与请求</h2>
              <p style={{ color: 'var(--text-primary)' }}>
                你可以在账户菜单中使用 <strong>删除账户</strong>（Delete Account）发起服务内账户删除。如需提出其他隐私问题或请求（包括依据适用法律行使访问、更正或删除权利），请联系{' '}
                <a href="mailto:me@andrewwangdev.com" style={inlineLinkStyle}>
                  me@andrewwangdev.com
                </a>
                。请勿在邮件中包含 API 密钥、JWT 或实验载荷。
              </p>
            </section>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', lineHeight: 1.7 }}>
            <section>
              <p style={{ color: 'var(--text-primary)' }}>This policy describes how the hosted Panic Design service processes account information, experiment traffic, and data used by its optional AI features.</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>1. Account and service data</h2>
              <ul style={{ color: 'var(--text-primary)', paddingLeft: '24px', marginTop: '12px' }}>
                <li style={{ marginBottom: '8px' }}><strong>Sign-in:</strong> GitHub OAuth supplies account details such as your GitHub ID, username, email address, and avatar for authentication and account management. Session and verification cookies support sign-in and bot checks.</li>
                <li style={{ marginBottom: '8px' }}><strong>Abuse prevention:</strong> We use request metadata, which can include IP addresses and request rates, to verify access and apply rate limits. Cloudflare Turnstile processes browser and network signals. See the <a href="https://www.cloudflare.com/en-gb/turnstile-privacy-policy/" target="_blank" rel="noopener noreferrer" style={inlineLinkStyle}>Turnstile Privacy Policy</a>.</li>
                <li style={{ marginBottom: '8px' }}><strong>Experiment records:</strong> We store token and quota records to manage access. Audit events can include an internal account ID, target URL, token ID or hint, Ray ID, edge location, execution time, fault, HTTP status, and timing. Avoid placing credentials or personal information in URLs.</li>
              </ul>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>2. Experiment traffic and AI features</h2>
              <p style={{ color: 'var(--text-primary)' }}>When an experiment forwards a request, the authorized target receives the request path, forwarded headers, and any request body sent upstream. The Gateway strips Panic Design credentials used for the experiment. Cloudflare may include or rewrite network headers, including IP-related headers, depending on how the target is hosted. The Gateway uses Cloudflare request metadata internally for policy matching and telemetry.</p>
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>When you use AI AutoFill or AI What-if, Cloudflare Workers AI processes your instruction along with the current form state for AutoFill or baseline experiment telemetry for What-if. Keep credentials and sensitive information out of prompts and experiment inputs. See <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/" target="_blank" rel="noopener noreferrer" style={inlineLinkStyle}>Cloudflare Workers AI data usage</a>.</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>3. Retention and account deletion</h2>
              <p style={{ color: 'var(--text-primary)' }}>The Gateway targets <strong>180 days</strong> for experiment audit log retention. Scheduled cleanup processes expired records in batches, so records can remain longer while a backlog is processed. Records with unparseable timestamps are preserved by the scheduled job.</p>
              <p style={{ color: 'var(--text-primary)', marginTop: '12px' }}>Deleting your account removes or replaces the GitHub profile fields in the active account record, revokes the Developer API Key, and marks active experiment tokens as revoked. Gateway requests are checked against revocation state with bounded caching. The account record retains its internal ID. Existing audit records remain linked to that ID and follow the audit retention process.</p>
            </section>

            <section>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '16px', color: 'var(--text-primary)' }}>4. Privacy questions and requests</h2>
              <p style={{ color: 'var(--text-primary)' }}>Use <strong>Delete Account</strong> in your account menu to request account deletion in the service. For other privacy questions or requests, including access, correction, or deletion under applicable law, contact <a href="mailto:me@andrewwangdev.com" style={inlineLinkStyle}>me@andrewwangdev.com</a>. Keep API keys, JWTs, and experiment payloads out of your message.</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
