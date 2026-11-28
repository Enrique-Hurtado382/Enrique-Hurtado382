package com.enriquehurtado.lienzoia

import com.enriquehurtado.lienzoia.engine.CpuInfo
import org.junit.Assert.assertEquals
import org.junit.Test

class CpuInfoTest {
    @Test
    fun cuentaListasDeNucleos() {
        assertEquals(8, CpuInfo.countCpuList("0-7"))
        assertEquals(5, CpuInfo.countCpuList("0-3,6"))
        assertEquals(2, CpuInfo.countCpuList("4, 7"))
        assertEquals(0, CpuInfo.countCpuList(""))
    }

    @Test
    fun eligeSoloLosNucleosRapidos() {
        // 1 núcleo a 3,4 GHz + 3 a 3,2 GHz + 4 a 2,2 GHz (estilo Dimensity 8500) -> 4 rápidos.
        val dimensity = listOf(2_200_000L, 2_200_000L, 2_200_000L, 2_200_000L, 3_200_000L, 3_200_000L, 3_200_000L, 3_400_000L)
        assertEquals(4, CpuInfo.pickPerformanceCores(dimensity, 4))
        // 4 grandes + 4 pequeños -> 4.
        assertEquals(4, CpuInfo.pickPerformanceCores(List(4) { 1_800_000L } + List(4) { 2_800_000L }, 4))
        // Todos iguales -> todos (máximo 8).
        assertEquals(8, CpuInfo.pickPerformanceCores(List(8) { 2_000_000L }, 4))
        // 2 grandes + 6 pequeños -> 2.
        assertEquals(2, CpuInfo.pickPerformanceCores(List(6) { 1_800_000L } + List(2) { 2_600_000L }, 4))
        // Sin datos -> valor de reserva.
        assertEquals(4, CpuInfo.pickPerformanceCores(emptyList(), 4))
    }
}
