# Security Policy

## Supported Versions

The supported release series for panic.design is **0.1.x**.

| Version | Security support |
| :--- | :--- |
| 0.1.x | Supported |
| Earlier releases | Unsupported |

---

## Reporting a Vulnerability

We appreciate the efforts of security researchers and developers in making **panic.design** safer.

If you believe you have discovered a security vulnerability in the Control Plane (`panic_design`) or Data Plane (`Panic_Design_Gateway`), please **do not open a public issue or discuss it in public channels**.

### Preferred Reporting Method

1. **GitHub Private Vulnerability Reporting (PVR)**:
   Please submit an advisory privately through the **[GitHub Security Advisory](https://github.com/AndrewWangDev/panic_design/security/advisories/new)** dashboard. Include the affected version, a concise reproduction, and relevant redacted evidence.

2. **Security Contact**:
   Alternatively, you can email our security team directly at:
   **`security@andrewwangdev.com`**

---

## Report handling

Maintainers review reports privately, assess their impact, and coordinate remediation and disclosure with the reporter. Flag any sensitive artifacts before sharing them.

## Scope & Critical Areas

Vulnerabilities of particular interest include:

* **Edge Isolation & Verification**: Fast-path cryptographic signature bypass (Web Crypto HS256), token forgery, or replay attacks.
* **Network & Ingress Security**: Server-Side Request Forgery (SSRF) bypasses against internal or loopback topologies.
* **Concurrency & Race Conditions**: Token quota exhaustion bypasses or Optimistic Concurrency Control (OCC) exploits.
* **State Synchronization**: Token and signing-salt revocation checks, including cache handling and failure modes.
