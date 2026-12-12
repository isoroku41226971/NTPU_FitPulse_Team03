$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Security.Cryptography;

public class PcscWatcher {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct SCARD_READERSTATE {
    public string szReader;
    public IntPtr pvUserData;
    public uint dwCurrentState;
    public uint dwEventState;
    public uint cbAtr;
    [MarshalAs(UnmanagedType.ByValArray, SizeConst = 36)]
    public byte[] rgbAtr;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct SCARD_IO_REQUEST {
    public uint dwProtocol;
    public uint cbPciLength;
  }

  [DllImport("winscard.dll")] public static extern uint SCardEstablishContext(uint dwScope, IntPtr pvReserved1, IntPtr pvReserved2, out IntPtr phContext);
  [DllImport("winscard.dll", CharSet = CharSet.Unicode)] public static extern uint SCardListReaders(IntPtr hContext, string mszGroups, char[] mszReaders, ref uint pcchReaders);
  [DllImport("winscard.dll", CharSet = CharSet.Unicode)] public static extern uint SCardGetStatusChange(IntPtr hContext, uint dwTimeout, [In, Out] SCARD_READERSTATE[] rgReaderStates, uint cReaders);
  [DllImport("winscard.dll", CharSet = CharSet.Unicode)] public static extern uint SCardConnect(IntPtr hContext, string szReader, uint dwShareMode, uint dwPreferredProtocols, out IntPtr phCard, out uint pdwActiveProtocol);
  [DllImport("winscard.dll")] public static extern uint SCardTransmit(IntPtr hCard, ref SCARD_IO_REQUEST pioSendPci, byte[] pbSendBuffer, uint cbSendLength, IntPtr pioRecvPci, byte[] pbRecvBuffer, ref uint pcbRecvLength);
  [DllImport("winscard.dll")] public static extern uint SCardDisconnect(IntPtr hCard, uint dwDisposition);
  [DllImport("winscard.dll")] public static extern uint SCardReleaseContext(IntPtr hContext);

  static byte[] Transmit(IntPtr card, uint proto, byte[] cmd, out ushort sw) {
    var pci = new SCARD_IO_REQUEST { dwProtocol = proto, cbPciLength = 8 };
    byte[] recv = new byte[258];
    uint recvLen = (uint)recv.Length;
    uint rc = SCardTransmit(card, ref pci, cmd, (uint)cmd.Length, IntPtr.Zero, recv, ref recvLen);
    if (rc != 0 || recvLen < 2) { sw = 0; return null; }
    sw = (ushort)((recv[recvLen - 2] << 8) | recv[recvLen - 1]);
    byte[] data = new byte[recvLen - 2];
    Array.Copy(recv, data, data.Length);
    return data;
  }

  static string HashToken(string prefix, byte[] material) {
    using (var sha = SHA256.Create()) {
      byte[] h = sha.ComputeHash(material);
      return prefix + BitConverter.ToString(h, 0, 6).Replace("-", "");
    }
  }

  static string[] ListReaders(IntPtr ctx) {
    uint len = 0;
    if (SCardListReaders(ctx, null, null, ref len) != 0 || len <= 1) return new string[0];
    char[] buf = new char[len];
    if (SCardListReaders(ctx, null, buf, ref len) != 0) return new string[0];
    return new string(buf).Split(new char[] { '\0' }, StringSplitOptions.RemoveEmptyEntries);
  }

  static void ReadToken(IntPtr ctx, string reader, byte[] atrBytes, out string cardType, out string token) {
    IntPtr card;
    uint proto;
    uint rc = SCardConnect(ctx, reader, 2, 3, out card, out proto);
    if (rc == 0) {
      try {
        ushort sw;
        byte[] nhiSelect = new byte[] { 0x00,0xA4,0x04,0x00,0x10,0xD1,0x58,0x00,0x00,0x01,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x11,0x00 };
        Transmit(card, proto, nhiSelect, out sw);
        if (sw == 0x9000 || (sw & 0xFF00) == 0x6100) {
          byte[] nhiRead = new byte[] { 0x00,0xCA,0x11,0x00,0x02,0x00,0x00 };
          byte[] nhiData = Transmit(card, proto, nhiRead, out sw);
          if (sw == 0x9000 && nhiData != null && nhiData.Length >= 12) {
            byte[] cardNoOnly = new byte[12];
            Array.Copy(nhiData, 0, cardNoOnly, 0, 12);
            cardType = "NHI";
            token = HashToken("NHI", cardNoOnly);
            return;
          }
        }
        byte[] cplc = Transmit(card, proto, new byte[] { 0x80,0xCA,0x9F,0x7F,0x00 }, out sw);
        if (sw == 0x9000 && cplc != null && cplc.Length >= 20) {
          cardType = "CPLC";
          token = HashToken("CHIP", cplc);
          return;
        }
      } finally {
        SCardDisconnect(card, 0);
      }
    }
    cardType = "ATR";
    token = HashToken("SC", atrBytes);
  }

  static void Emit(string json) {
    Console.WriteLine(json);
    Console.Out.Flush();
  }

  static string EscapeJson(string value) {
    return value.Replace("\\", "\\\\").Replace("\"", "\\\"");
  }

  public static void RunLoop() {
    string lastKey = "";
    string activeToken = "";
    string activeType = "";
    bool wasPresent = false;
    string activeReader = "";

    while (true) {
      IntPtr ctx;
      if (SCardEstablishContext(2, IntPtr.Zero, IntPtr.Zero, out ctx) != 0) {
        if (lastKey != "no_reader") {
          Emit("{\"event\":\"no_reader\"}");
          lastKey = "no_reader";
        }
        wasPresent = false;
        activeToken = "";
        System.Threading.Thread.Sleep(1500);
        continue;
      }

      try {
        string[] readers = ListReaders(ctx);
        if (readers.Length == 0) {
          if (lastKey != "no_reader") {
            Emit("{\"event\":\"no_reader\"}");
            lastKey = "no_reader";
          }
          wasPresent = false;
          activeToken = "";
          System.Threading.Thread.Sleep(1500);
          continue;
        }

        string reader = readers[0];
        if (reader != activeReader) {
          activeReader = reader;
          wasPresent = false;
          activeToken = "";
        }

        var states = new SCARD_READERSTATE[] {
          new SCARD_READERSTATE { szReader = reader, dwCurrentState = 0, rgbAtr = new byte[36] }
        };

        while (true) {
          uint rc = SCardGetStatusChange(ctx, 1200, states, 1);
          if (rc == 0x8010000A) { // SCARD_E_TIMEOUT
            if (lastKey == "") {
              Emit("{\"event\":\"ready\",\"reader\":\"" + EscapeJson(reader) + "\"}");
              lastKey = "ready|" + reader;
            }
            string[] current = ListReaders(ctx);
            if (current.Length == 0 || current[0] != reader) break;
            continue;
          }
          if (rc != 0) break;

          states[0].dwCurrentState = states[0].dwEventState & 0xFFFF00FF;
          bool present = (states[0].dwEventState & 0x20) != 0;
          bool mute = (states[0].dwEventState & 0x200) != 0;

          if (!present) {
            activeToken = "";
            activeType = "";
            if (wasPresent) {
              wasPresent = false;
              Emit("{\"event\":\"card_removed\",\"reader\":\"" + EscapeJson(reader) + "\"}");
              lastKey = "removed|" + reader;
            } else if (lastKey != "ready|" + reader) {
              Emit("{\"event\":\"ready\",\"reader\":\"" + EscapeJson(reader) + "\"}");
              lastKey = "ready|" + reader;
            }
          } else {
            wasPresent = true;
            if (mute || states[0].cbAtr == 0) {
              activeToken = "";
              if (lastKey != "mute|" + reader) {
                Emit("{\"event\":\"card_mute\",\"reader\":\"" + EscapeJson(reader) + "\"}");
                lastKey = "mute|" + reader;
              }
            } else {
              if (activeToken == "") {
                byte[] atr = new byte[states[0].cbAtr];
                Array.Copy(states[0].rgbAtr, atr, atr.Length);
                ReadToken(ctx, reader, atr, out activeType, out activeToken);
              }
              string key = "inserted|" + reader + "|" + activeToken;
              if (lastKey != key) {
                Emit("{\"event\":\"card_inserted\",\"reader\":\"" + EscapeJson(reader) + "\",\"cardType\":\"" + activeType + "\",\"cardUid\":\"" + activeToken + "\"}");
                lastKey = key;
              }
            }
          }
        }
      } finally {
        SCardReleaseContext(ctx);
      }

      System.Threading.Thread.Sleep(500);
    }
  }
}
"@

[PcscWatcher]::RunLoop()
