# TruckLog Mobile — Documentación Técnica

## Stack Tecnológico

| Tecnología | Versión | Propósito |
|-----------|---------|-----------|
| Expo SDK | 54 | Framework React Native |
| React Native | 0.81.5 | Core mobile |
| expo-sqlite | 16.x | Base de datos offline |
| expo-router | 6.x | Navegación (file-based) |
| NativeWind | 4.x | Tailwind CSS para RN |
| expo-mail-composer | 15.x | Envío de emails nativos |
| expo-haptics | 15.x | Feedback táctil |
| expo-sharing | 14.x | Compartir archivos |
| xlsx | 0.18.x | Generación de Excel |
| @react-native-community/netinfo | 11.x | Detección de conectividad |

---

## Requisitos Previos

1. **Node.js** v18+ instalado
2. **Cuenta de Expo** (gratis): https://expo.dev/signup
3. **EAS CLI** instalado globalmente:
   ```bash
   npm install -g eas-cli
   ```
4. **Android Studio** (opcional, solo si quieres emulador local)

---

## Instalación del Proyecto

```bash
# Clonar / descargar el proyecto
cd TruckLog

# Instalar dependencias
npm install

# Iniciar en modo desarrollo
npx expo start
```

Para probar en dispositivo físico: Descargar **Expo Go** desde Play Store y escanear el QR.

---

## Generar APK de Prueba (Preview)

### 1. Configurar EAS

```bash
# Login en tu cuenta Expo
eas login

# Configurar EAS Build (solo la primera vez)
eas build:configure
```

Esto creará un archivo `eas.json`. Asegúrate de que tenga el perfil `preview`:

```json
{
  "build": {
    "preview": {
      "distribution": "internal",
      "android": {
        "buildType": "apk"
      }
    },
    "production": {
      "android": {
        "buildType": "app-bundle"
      }
    }
  }
}
```

### 2. Generar el APK

```bash
eas build -p android --profile preview
```

> ⏱ La primera build tarda ~10–15 minutos. Las siguientes son más rápidas.

### 3. Descargar e Instalar

Una vez completada, EAS te dará un link de descarga. Descarga el `.apk` y transferilo al celular para instalar.

> **Nota:** Puede que necesites habilitar "Instalar apps de fuentes desconocidas" en Configuración > Seguridad.

---

## Generar AAB para Play Store (Producción)

```bash
eas build -p android --profile production
```

Esto genera un `.aab` (Android App Bundle) que podés subir directamente a Google Play Console.

---

## Estructura del Proyecto

```
TruckLog/
├── app/                        # Pantallas (file-based routing)
│   ├── _layout.tsx            # Root: SQLite → Auth → Theme → Sync
│   ├── (auth)/                # Login y Registro
│   │   ├── login.tsx
│   │   └── register.tsx
│   └── (tabs)/                # Navegación principal
│       ├── turno.tsx          # Formulario + Reporte + Export
│       ├── historial.tsx      # Lista de registros + Detalle
│       └── config.tsx         # Email, Empleados, Tema
├── components/ui/             # Componentes reutilizables
│   └── index.tsx              # Input, Button, Card, StatusBadge
├── contexts/                  # Estado global
│   ├── AuthContext.tsx        # Autenticación
│   ├── ThemeContext.tsx       # Modo claro/oscuro
│   └── SyncContext.tsx        # Sync automático
├── db/                        # Base de datos
│   ├── schema.ts              # Tipos TypeScript
│   ├── migrations.ts          # Migraciones con PRAGMA user_version
│   └── repositories/          # CRUD por tabla
│       ├── userRepository.ts
│       ├── recordRepository.ts
│       └── settingsRepository.ts
├── services/                  # Lógica de negocio
│   ├── emailService.ts        # Envío de emails
│   └── exportService.ts       # Exportación XLSX
└── assets/images/             # Iconos y splash
```

---

## Base de Datos

- **Motor**: SQLite (via `expo-sqlite`)
- **Tablas**: `users`, `records`, `settings`
- **Migraciones**: Patrón `PRAGMA user_version` (actualmente versión 2)
- **Seguridad**: Contraseñas hasheadas con SHA-256 (`expo-crypto`)
- **Índices**: Compuestos en `(owner_id, status)` y `(owner_id, timestamp)` para queries rápidas

---

## Flujo de Sincronización

1. El operador registra una carga → se guarda en SQLite con `status: 'pending'`
2. Si hay internet → se abre el mail composer con los datos formateados
3. Si el mail se envía → `status` cambia a `'sent'`
4. Si NO hay internet → queda `'pending'`
5. Cuando la app detecta una transición **offline → online** (via NetInfo), el `SyncEngine` barre automáticamente todos los registros pendientes e intenta enviarlos

---

## Variables de Entorno

No se requieren variables de entorno. Toda la configuración se maneja dentro de la app:
- **Email de reportes**: Configurado por el dueño en la pestaña **Config**
- **Tema**: Configurado en **Config** → Apariencia

---

## Troubleshooting

| Problema | Solución |
|----------|----------|
| `eas build` falla | Verificar que `app.json` tenga `android.package` definido |
| Metro Bundler no arranca | `npx expo start --clear` (limpia cache) |
| Error de SQLite | Borrar la app del dispositivo para reiniciar la DB |
| No se puede enviar email | Verificar que haya una app de email configurada en el dispositivo |
