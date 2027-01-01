using System.IO;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;

namespace QueryMap.Ssms
{
    /// <summary>Panel sayfası ile eklenti arasında gidip gelen ileti (alanlar panel.mjs'in başında anlatılır).</summary>
    [DataContract]
    public sealed class Mesaj
    {
        [DataMember(EmitDefaultValue = false)] public string tip;
        [DataMember(EmitDefaultValue = false)] public string sql;
        [DataMember(EmitDefaultValue = false)] public string ad;
        [DataMember(EmitDefaultValue = false)] public string metin;
        [DataMember(EmitDefaultValue = false)] public int? surum;
        [DataMember(EmitDefaultValue = false)] public int? satir;
        [DataMember(EmitDefaultValue = false)] public bool? koyu;
        [DataMember(EmitDefaultValue = false)] public bool? ok;

        static readonly DataContractJsonSerializer Cevirici = new DataContractJsonSerializer(typeof(Mesaj));

        public string Yaz()
        {
            using (var b = new MemoryStream()) { Cevirici.WriteObject(b, this); return Encoding.UTF8.GetString(b.ToArray()); }
        }

        public static Mesaj Oku(string json)
        {
            using (var b = new MemoryStream(Encoding.UTF8.GetBytes(json))) return (Mesaj)Cevirici.ReadObject(b);
        }

        /// <summary>İki metin arasında değişen tek parça: baştan kaç harf aynı, eskide kaç harf çıkıyor, yerine ne geliyor.</summary>
        public static void Fark(string eski, string yeni, out int bas, out int cikan, out string gelen)
        {
            int enAz = System.Math.Min(eski.Length, yeni.Length), son = 0;
            for (bas = 0; bas < enAz && eski[bas] == yeni[bas]; bas++) { }
            while (son < enAz - bas && eski[eski.Length - 1 - son] == yeni[yeni.Length - 1 - son]) son++;
            // \r\n'nin ortasından bölme: düzenleyici yarım satır sonunu iki satır sayar
            if (bas > 0 && eski[bas - 1] == '\r') bas--;
            if (son > 0 && eski[eski.Length - son] == '\n' && eski.Length - son > bas && eski[eski.Length - son - 1] == '\r') son--;
            cikan = eski.Length - bas - son;
            gelen = yeni.Substring(bas, yeni.Length - bas - son);
        }
    }
}
